#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const detectModule = require('./src/detect');
const driver = require('./src/driver');
const pyenv = require('./src/pyenv');

const SUPPORTED_EXTENSIONS = ['.lua', '.luau'];

function parseArgs(argv) {
  const args = {
    inputs: [],
    output: null,
    detect: false,
    plugin: null,
    noDevirt: false,
    noHooks: false,
    noFold: false,
    debug: false,
    strings: false,
    keepHarness: false,
    keepPreamble: false,
    timeout: 90,
    budget: 30,
    maxRuns: 12,
    devirtRounds: 200,
    executor: 'Wave',
    inputText: null,
    depth: 4,
    layer: 1,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--detect') { args.detect = true; }
    else if (a === '--plugin') { args.plugin = argv[++i]; }
    else if (a === '--no-devirt') { args.noDevirt = true; }
    else if (a === '--no-hooks') { args.noHooks = true; }
    else if (a === '--no-fold') { args.noFold = true; }
    else if (a === '--debug') { args.debug = true; }
    else if (a === '--strings') { args.strings = true; }
    else if (a === '--keep-harness') { args.keepHarness = true; }
    else if (a === '--keep-preamble') { args.keepPreamble = true; }
    else if (a === '-o' || a === '--output') { args.output = argv[++i]; }
    else if (a === '--timeout') { args.timeout = parseInt(argv[++i], 10); }
    else if (a === '--prelude-file') { args.preludeFile = argv[++i]; }
    else if (a === '--budget') { args.budget = parseInt(argv[++i], 10); }
    else if (a === '--max-runs') { args.maxRuns = parseInt(argv[++i], 10); }
    else if (a === '--devirt-rounds') { args.devirtRounds = parseInt(argv[++i], 10); }
    else if (a === '--executor') { args.executor = argv[++i]; }
    else if (a === '--input-text') { args.inputText = argv[++i]; }
    else if (a === '--depth') { args.depth = parseInt(argv[++i], 10); }
    else if (a === '--cfg-json') {
      // extra harness CFG as inline JSON or '@file.json' (e.g. readfile_map,
      // http_map, real_json) -- merged into the cfg of every run
      let spec = argv[++i];
      if (spec.startsWith('@')) spec = fs.readFileSync(spec.slice(1), 'utf8');
      args.cfgJson = JSON.parse(spec);
    }
    else if (!a.startsWith('-')) { args.inputs.push(a); }
  }

  return args;
}

class Job {
  constructor(inputPath, source, args, tracePath, debug, obfuscator = '') {
    this.input = inputPath;
    this.source = source;
    this.sourcePath = inputPath;
    this.args = args;
    this.tracePath = tracePath;
    this.debug = debug;
    this.obfuscator = obfuscator;
  }

  creditHeader() {
    return '';
  }

  get base() {
    return this.tracePath.replace(/\.(deobf\.luau|luau)$/, '');
  }

  path(suffix) {
    return this.base + suffix;
  }

  wrote(p) {
    if (this.debug) process.stderr.write(`[+] wrote ${p}\n`);
  }

  write(p, text, encoding = 'utf8') {
    fs.writeFileSync(p, text, { encoding });
    this.wrote(p);
    return p;
  }

  get outdir() {
    return path.dirname(path.resolve(this.tracePath));
  }
}

const ARTIFACT_SUFFIX_RE = /^(strings\.txt|protos\.json|devirt\.luau|chunk_\d+_\d+\.(luau|args\.txt))$/;

// Side artifacts (.strings.txt, .protos.json, .chunk_*.luau) are written next
// to the trace path. Without --debug that is a temp workdir which is deleted
// at the end of the run, so copy everything next to the final result.
function copyArtifacts(job, final) {
  const base = job.tracePath.replace(/\.(deobf\.luau|luau)$/, '');
  const prefix = path.basename(base) + '.';
  let names;
  try {
    names = fs.readdirSync(path.dirname(base));
  } catch {
    return [];
  }
  const copied = [];
  for (const name of names) {
    if (!name.startsWith(prefix)) continue;
    const suffix = name.slice(prefix.length);
    if (!ARTIFACT_SUFFIX_RE.test(suffix)) continue;
    const src = path.join(path.dirname(base), name);
    const dst = String(final) + '.' + suffix;
    if (path.resolve(src) !== path.resolve(dst)) {
      fs.copyFileSync(src, dst);
      process.stderr.write(`[+] artifact: ${dst}\n`);
    }
    copied.push(dst);
  }
  return copied;
}

// Reorganize a lifted result into a navigable file (metadata header, function
// index, bannered sections, strings appendix). Best-effort: any failure keeps
// the plain result untouched.
function organizeResult(final, copied, tag) {
  let size = 0;
  try { size = fs.statSync(final).size; } catch { return; }
  if (size === 0) return;
  let py;
  try { py = pyenv.getPythonBin(); } catch { return; }
  const stringsArtifact = (copied || []).find(p => /\.strings\.txt$/.test(p));
  const outPath = final.replace(/\.lua$/, '') + '.reorganized.lua';
  const argv = [path.join(__dirname, 'reconstruct.py'), final, '-o', outPath];
  if (stringsArtifact) argv.push('--strings', stringsArtifact);
  argv.push('--meta', `obfuscator: ${tag}`);
  try {
    execFileSync(py, argv, { stdio: ['ignore', 'pipe', 'pipe'] });
    process.stderr.write(`[+] reorganized: ${outPath}\n`);
  } catch (err) {
    process.stderr.write(`[!] reorganize failed: ${err.message || err}\n`);
  }
}

const NESTED_VM_NOTE =
  '[!] {tag}: the nested VM cannot run standalone — it receives its program\n' +
  '    (bytecode/constants) as call arguments from the parent VM at runtime.\n' +
  "    The parent's .strings.txt still contains every string the nested layer\n" +
  '    decrypted while executing inside the parent trace.\n';

const ARGV_ENTRY_RE = /\):\s*[A-Za-z_]\w*\s*\(\s*\.\.\.\s*\)\s*;\s*$/;

// A lifted layer under 500 bytes is either empty (trace failed before any code
// ran) or a thin shell around a recovered chunk. Say which, instead of
// presenting a useless result as success.
function reportThinResult(final, copied, tag) {
  let size = 0;
  try { size = fs.statSync(final).size; } catch { return; }
  if (size >= 500) return;
  const chunks = copied.filter(p => /\.chunk_\d+_\d+\.luau$/.test(p));
  if (chunks.length > 0) {
    process.stderr.write(`[!] ${tag}: the lifted outer layer is a thin shell (${size} bytes) — the real program is the recovered chunk:\n`);
    for (const c of chunks) process.stderr.write(`    ${c}\n`);
  } else if (size < 64) {
    process.stderr.write(
      `[!] ${tag}: the trace produced nothing liftable — this file is a Luraph VM module whose\n` +
      '    entry (":...(...)" at the end of the file) receives its program as call arguments\n' +
      '    from a loader. Standalone execution fails before any code runs, so without the\n' +
      '    loader there is nothing to devirtualize.\n');
  }
}

// A recovered chunk may itself be obfuscated (a VM inside a VM). Feed every
// chunk that still detects as an obfuscator back through the full pipeline,
// depth-limited. Plain payloads (the real program) are left as they are.
async function recurseChunks(copied, args) {
  if (!args.depth || args.depth <= 0) {
    const deeper = copied.filter(p => /\.chunk_\d+_\d+\.luau$/.test(p));
    if (deeper.length) {
      process.stderr.write(`[*] ${deeper.length} nested chunk(s) left unprocessed (--depth 0)\n`);
    }
    return;
  }
  const layer = args.layer || 1;
  const chunkFiles = copied.filter(p => /\.chunk_\d+_\d+\.luau$/.test(p));
  for (const chunkPath of chunkFiles) {
    const tag = path.basename(chunkPath);
    let det;
    try {
      det = detectModule.detect(fs.readFileSync(chunkPath, 'latin1'));
    } catch {
      continue;
    }
    if (det.plugin.name === 'generic' || det.confidence < 0.5) {
      process.stderr.write(`[*] layer ${layer + 1}: ${tag} looks like a plain payload (no nested obfuscation) — this is the recovered program\n`);
      continue;
    }
    process.stderr.write(`[*] layer ${layer + 1}: ${tag} is nested ${det.plugin.label} (${det.confidence.toFixed(2)}); running the pipeline on it (depth left ${args.depth})\n`);
    const childArgs = Object.assign({}, args, {
      inputs: [chunkPath],
      output: chunkPath.replace(/\.luau$/, '.inner.lua'),
      strings: true,
      depth: args.depth - 1,
      layer: layer + 1,
    });
    const argsPath = chunkPath.replace(/\.luau$/, '.args.txt');
    if (fs.existsSync(argsPath)) {
      const enc = fs.readFileSync(argsPath, 'latin1').trim();
      if (enc) {
        childArgs.cfgJson = Object.assign({}, args.cfgJson, { chunk_args_enc: enc });
        process.stderr.write(`[*] ${tag}: replaying with captured call arguments (${enc.length} bytes)\n`);
      }
    }
    try {
      const childResult = await processFile(chunkPath, childArgs);
      if (childResult && fs.existsSync(childResult) && fs.statSync(childResult).size < 64) {
        process.stderr.write(NESTED_VM_NOTE.replace(/\{tag\}/g, tag));
      }
      if (childResult && fs.existsSync(childResult) && fs.statSync(childResult).size >= 64) {
        LAYER_CHAIN.push({ layer: layer + 1, file: path.basename(chunkPath), obfuscator: det.plugin.label });
      }
    } catch (err) {
      process.stderr.write(`[!] layer ${layer + 1}: recursion into ${tag} failed: ${err.message || err}\n`);
    }
  }
}

const LAYER_CHAIN = [];

function reportLayerChain() {
  if (LAYER_CHAIN.length === 0) return;
  process.stderr.write('\n[*] layer chain (outer -> inner):\n');
  process.stderr.write('    1  input file\n');
  const seen = new Set();
  for (const c of LAYER_CHAIN) {
    const key = `${c.layer}:${c.file}`;
    if (seen.has(key)) continue;
    seen.add(key);
    process.stderr.write(`    ${c.layer}  ${c.file}  (${c.obfuscator})\n`);
  }
  process.stderr.write(
    '[*] the innermost interpreter is not liftable to source; each layer above it is,\n' +
    '    and every string each layer decrypted is in that layer\'s .strings.txt\n');
  const outDir = path.dirname(path.resolve(process.argv[2] || '.'));
  const chainPath = path.join(outDir, 'layer-chain.txt');
  const lines = ['layer\tfile\tobfuscator', '1\t(input file)\t(input)'];
  const written = new Set();
  for (const c of LAYER_CHAIN) {
    const key = `${c.layer}:${c.file}`;
    if (written.has(key)) continue;
    written.add(key);
    lines.push(`${c.layer}\t${c.file}\t${c.obfuscator}`);
  }
  try {
    fs.writeFileSync(chainPath, lines.join('\n') + '\n');
    process.stderr.write(`[+] layer chain written: ${chainPath}\n`);
  } catch {}
}

function collectInputFiles(rawPaths) {
  const files = [];
  const seen = new Set();

  for (const raw of rawPaths) {
    const abs = path.resolve(raw);
    if (!fs.existsSync(abs)) {
      process.stderr.write(`[!] path not found, skipping: ${raw}\n`);
      continue;
    }
    const stat = fs.statSync(abs);
    if (stat.isDirectory()) {
      const entries = fs.readdirSync(abs, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isFile() && SUPPORTED_EXTENSIONS.includes(path.extname(entry.name).toLowerCase())) {
          const filePath = path.join(abs, entry.name);
          if (!seen.has(filePath)) {
            seen.add(filePath);
            files.push(filePath);
          }
        }
      }
    } else if (stat.isFile()) {
      const ext = path.extname(abs).toLowerCase();
      if (!SUPPORTED_EXTENSIONS.includes(ext)) {
        process.stderr.write(`[!] unsupported extension for ${raw} (expected ${SUPPORTED_EXTENSIONS.join(', ')})\n`);
        continue;
      }
      if (!seen.has(abs)) {
        seen.add(abs);
        files.push(abs);
      }
    }
  }

  return files;
}

async function processFile(absInput, args) {
  const source = fs.readFileSync(absInput, 'latin1');
  let plugin, confidence;
  if (args.plugin) {
    plugin = detectModule.byName(args.plugin); // force a plugin (e.g. v14.x headers score 0.3)
    confidence = 1.0;
  } else {
    ({ plugin, confidence } = detectModule.detect(source));
  }

  if (args.detect) {
    console.log(`${path.basename(absInput)}\t${plugin.name}\t${confidence.toFixed(2)}\t${plugin.label}`);
    return;
  }

  process.stderr.write(`[*] obfuscator: ${plugin.label} (detected, ${confidence.toFixed(2)})\n`);

  if (ARGV_ENTRY_RE.test(source)) {
    process.stderr.write('[*] module-style entry (":...(...)" at the end): this file expects call arguments from its loader; the trace may fail before capturing anything\n');
  }

  const outdir = path.join(path.dirname(absInput), 'output');
  fs.mkdirSync(outdir, { recursive: true });

  const tracename = path.basename(absInput).replace(/(\.luau?|\.txt)?$/, '.deobf.luau');
  const os = require('os');
  const workdir = args.debug ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'deobf_node_'));

  const tracePath = args.debug
    ? (args.output || path.join(outdir, tracename))
    : path.join(workdir, tracename);
  const final = (args.output && args.inputs.length === 1)
    ? args.output
    : path.join(outdir, path.basename(absInput));

  fs.mkdirSync(path.dirname(path.resolve(final)), { recursive: true });

  try {
    const fixed = detectModule.restoreHeaderNewline(source);
    let jobSource = source;
    let sourcePath = absInput;

    if (fixed !== source) {
      process.stderr.write('[*] header comment ran into the code: split it\n');
      jobSource = fixed;
      sourcePath = path.join(workdir || outdir, path.basename(absInput) + '.src.lua');
      fs.writeFileSync(sourcePath, fixed, 'latin1');
    }

    const job = new Job(absInput, jobSource, args, tracePath, args.debug, plugin.label);
    job.sourcePath = sourcePath;

    let result;
    if (plugin.name === 'luarmor_client') {
      // Auth-gated loader: control flow is not virtualized, but tracing deadlocks
      // on wall-clock anti-tamper (docs/LUARMOR_NOTES.md §4, §8). Route instead.
      throw new Error(
        'Luarmor whitelist client detected — devirtualization/tracing not applicable. ' +
        'Use tools/luarmor_probe.py to classify and split loader vs payload.'
      );
    } else if (plugin.name === 'luraph_v15') {
      result = await driver.run(job);
    } else {
      result = await driver.runGeneric(job);
    }

    if (final && result && fs.existsSync(result)) {
      let content = fs.readFileSync(result, 'utf8');
      content = content.replace(/^(\s*--(?:[ \t]*(?:Deobfuscated by|Detected obfuscation|Local names are inferred|source:|NOTE: reconstructed|during the trace)[^\n]*\n?|\s*\n))+/, '');
      fs.writeFileSync(final, content, 'utf8');
      process.stderr.write(`[+] result: ${final}\n`);
      const copied = copyArtifacts(job, final);
      await recurseChunks(copied, args);
      organizeResult(final, copied, plugin.label);
      reportThinResult(final, copied, path.basename(absInput));
      return final;
    }
    process.stderr.write(`[!] no result for ${path.basename(absInput)}\n`);
    return null;
  } finally {
    if (workdir && fs.existsSync(workdir)) {
      try { fs.rmSync(workdir, { recursive: true, force: true }); } catch {}
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.inputs.length === 0) {
    console.error('Usage: node deob.js <input.lua | folder> [more_files_or_folders...] [-o <output.lua>] [--plugin <name>] [--no-devirt] [--debug] [--detect] [--depth <n>]');
    console.error('    --depth <n>   how many nested VM layers to follow (default 4; 0 = outer layer only)');
    process.exit(2);
  }

  const files = collectInputFiles(args.inputs);
  if (files.length === 0) {
    console.error('[!] no valid .lua / .luau input files found');
    process.exit(1);
  }

  if (args.detect) {
    for (const file of files) {
      const source = fs.readFileSync(file, 'latin1');
      let plugin, confidence;
      if (args.plugin) { plugin = detectModule.byName(args.plugin); confidence = 1.0; }
      else ({ plugin, confidence } = detectModule.detect(source));
      console.log(`${path.basename(file)}\t${plugin.name}\t${confidence.toFixed(2)}\t${plugin.label}`);
    }
    return;
  }

  if (files.length > 1 && args.output) {
    process.stderr.write('[!] --output is ignored for multiple inputs (each file goes into its own output/ folder)\n');
  }

  let succeeded = 0;
  let failed = 0;

  for (const file of files) {
    const L = args.layer || 1;
    process.stderr.write(`\n[*] ${L > 1 ? `layer ${L}: ` : ''}processing ${file}\n`);
    try {
      const res = await processFile(file, args);
      if (res) succeeded++;
      else failed++;
    } catch (err) {
      process.stderr.write(`[!] failed on ${path.basename(file)}: ${err.message || err}\n`);
      failed++;
    }
  }

  reportLayerChain();
  process.stderr.write(`\n[*] done: ${succeeded} succeeded, ${failed} failed out of ${files.length}\n`);
  if (failed > 0 && succeeded === 0) process.exit(1);
}

main().catch(err => {
  process.stderr.write('[!] Fatal error: ' + (err.message || err) + '\n');
  process.exit(1);
});
