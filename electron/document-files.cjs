const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { hash, hashFile, MAX_DOCUMENT_BYTES, atomicWrite, readLimited, writeSnapshot, validatedProjectJSON, validateProject, samePath } = require('./core.cjs');
const FORMATS = ['wraiter', 'odt', 'docx', 'txt', 'md', 'html'];
const formatOf = target => ({ htm: 'html', markdown: 'md' }[path.extname(target).slice(1).toLowerCase()] || path.extname(target).slice(1).toLowerCase());
const MAX_NATIVE_BYTES = 100 * 1024 * 1024;
const sourceSizeLimit = target => formatOf(target) === 'wraiter' ? MAX_DOCUMENT_BYTES : MAX_NATIVE_BYTES;
const hashFields = project => ({ title: project.title, chapters: project.chapters, documentStyle: project.documentStyle, language: project.language, layout: project.layout, ...(project.namedStyles?.length ? { namedStyles: project.namedStyles } : {}), ...(project.printLayout ? { printLayout: project.printLayout } : {}) });
const oldHashFields = project => ({ title: project.title, chapters: project.chapters, documentStyle: project.documentStyle, language: project.language, layout: project.layout });
const legacyContentHash = project => hash(JSON.stringify(oldHashFields(project), (key, value) => key === 'pageBreakBefore' && value == null ? undefined : value));
const optionalDefaults = new Set(['pageBreakBefore', 'spaceBefore', 'leftIndent', 'rightIndent', 'wrap', 'cellBackground', 'cellBorder', 'namedStyle', 'tabStops']);
function publicNode(node, sharedIds = new Set()) {
  const result = { ...node };
  if (node.marks) { const marks = node.marks.filter(mark => mark?.type !== 'commentAnchor' || sharedIds.has(mark.attrs?.id)); if (marks.length) result.marks = marks; else delete result.marks; }
  if (node.content) {
    result.content = [];
    for (const child of node.content.map(child => publicNode(child, sharedIds))) {
      const previous = result.content.at(-1);
      if (previous?.type === 'text' && child.type === 'text' && JSON.stringify({ ...previous, text: '' }) === JSON.stringify({ ...child, text: '' })) previous.text += child.text;
      else result.content.push(child);
    }
  }
  return result;
}
const publicFields = project => {
  const sharedComments = (project.comments || []).filter(comment => ['docx', 'odt'].includes(comment.origin));
  const sharedIds = new Set(sharedComments.map(comment => comment.id));
  return { ...hashFields(project), chapters: project.chapters.map(chapter => ({ ...chapter, content: publicNode(chapter.content, sharedIds) })), ...(sharedComments.length ? { sharedComments } : {}) };
};
const interimContentHash = project => hash(JSON.stringify({ ...oldHashFields(project), chapters: project.chapters.map(chapter => ({ ...chapter, content: publicNode(chapter.content) })) }, (key, value) => key === 'pageBreakBefore' && value == null ? undefined : value));
const contentHash = project => hash(JSON.stringify(publicFields(project), (key, value) => optionalDefaults.has(key) && value == null ? undefined : value));
// Older sidecars included private marks in the hash. Only upgrade a hash when
// it matches the exact saved project; a pending document edit must remain dirty.
function migrateBinding(binding, project) {
  if (!binding || !project || !binding.contentHash) return binding;
  // Earlier hashes did not include style definitions. Only migrate that shape
  // for projects that have no definitions; otherwise a style edit is dirty.
  return !project.namedStyles?.length && !project.printLayout && [legacyContentHash(project), interimContentHash(project)].includes(binding.contentHash) ? { ...binding, contentHash: contentHash(project) } : binding;
}
class DocumentFiles {
  constructor(store, directory) { this.store = store; this.directory = directory; this.binding = null; this.openings = new Map(); this.targets = new Map(); this.lastSidecarSnapshot = null; }
  sidecar(target) { return path.join(this.directory, 'Format state', `${hash(process.platform === 'win32' ? path.resolve(target).toLowerCase() : path.resolve(target))}.json`); }
  async readSidecar(target) { try { return JSON.parse((await readLimited(this.sidecar(target), 70 * 1024 * 1024)).toString('utf8')); } catch { return null; } }
  async recover() {
    const target = this.store.currentPath;
    if (!target || formatOf(target) === 'wraiter') { this.binding = null; return; }
    const saved = await this.readSidecar(target);
    const binding = migrateBinding(saved?.binding, saved?.project);
    this.binding = { ...binding, path: target, format: formatOf(target), contentHash: binding?.contentHash || '', fidelity: binding?.fidelity || {}, reviewed: binding?.reviewed || false };
  }
  async sourceStatus(force = false) {
    const target = this.store.currentPath;
    if (!target) return { state: 'unsaved', path: null };
    try {
      const stat = await fs.stat(target, { bigint: true });
      if (!stat.isFile()) return { state: 'unavailable', path: target, message: 'The document path no longer points to a file.' };
      const key = [target, stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
      // Poll metadata cheaply; hash again on focus, a new binding or a disk change.
      if (force || this.sourceCheck?.key !== key) this.sourceCheck = { key, hash: await hashFile(target, sourceSizeLimit(target)) };
      return { state: this.sourceCheck.hash === this.store.expectedHash ? 'unchanged' : 'changed', path: target };
    } catch (error) {
      this.sourceCheck = null;
      return { state: ['ENOENT', 'ENOTDIR'].includes(error.code) ? 'missing' : 'unavailable', path: target, message: 'The document could not be read. It may be in use by another application.' };
    }
  }
  async open(target, { fresh = false } = {}) {
    const format = formatOf(target);
    if (!FORMATS.includes(format)) throw new Error('Choose an ODT, DOCX, WRAITER, Markdown, HTML or plain text document.');
    let bytes;
    for (let attempt = 0; ; attempt++) {
      try { bytes = await readLimited(target, sourceSizeLimit(target)); break; }
      catch (error) {
        if (!fresh || attempt >= 3 || !['ENOENT', 'EBUSY', 'EACCES', 'EPERM'].includes(error.code)) throw error;
        await delay(80 * (attempt + 1));
      }
    }
    const fingerprint = hash(bytes);
    if (format === 'wraiter') { const result = await this.store.replace(JSON.parse(bytes.toString('utf8')), path.resolve(target), fingerprint); this.binding = null; return { ...result, binding: null }; }
    // Sidecars can contain recovery-only edits. Refresh must parse the actual
    // file even when its bytes still match the last saved fingerprint.
    const saved = fresh ? null : await this.readSidecar(target);
    if (saved?.sourceHash === fingerprint && saved.project) {
      try {
        // replace() validates before archiving or writing recovery.
        const result = await this.store.replace(saved.project, path.resolve(target), fingerprint);
        this.binding = { ...migrateBinding(saved.binding, saved.project), path: path.resolve(target), format };
        return { ...result, binding: this.binding };
      } catch (error) { if (error.code && error.code !== 'ENOENT') throw error; }
    }
    const token = crypto.randomUUID();
    this.openings.set(token, { path: path.resolve(target), format, sourceHash: fingerprint });
    return { import: true, openToken: token, name: path.basename(target, path.extname(target)), extension: `.${format}`, bytes: new Uint8Array(bytes), path: path.resolve(target), format };
  }
  async bind(project, { openToken, fidelity = {} }) {
    validateProject(project);
    const source = this.openings.get(openToken);
    if (!source) throw new Error('Reopen this document before attaching its file.');
    if (await hashFile(source.path, sourceSizeLimit(source.path)) !== source.sourceHash) throw new Error('The original file changed while opening. Reopen it to load the latest version.');
    const result = await this.store.replace(project, source.path, source.sourceHash);
    this.binding = { path: source.path, format: source.format, contentHash: contentHash(project), fidelity, reviewed: !fidelity.requiresReview };
    this.openings.delete(openToken);
    await this.saveSidecar(project);
    return { ...result, binding: this.binding };
  }
  async authorizeTarget(target) {
    const format = formatOf(target);
    if (!FORMATS.includes(format) || !path.isAbsolute(target)) throw new Error('Choose a supported document format.');
    let expectedHash = null;
    try { expectedHash = await hashFile(target, sourceSizeLimit(target)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const token = crypto.randomUUID(); this.targets.set(token, { path: target, format, expectedHash }); return { path: target, format, token };
  }
  async saveSidecar(project) {
    if (this.binding) {
      const target = this.sidecar(this.binding.path), data = JSON.stringify({ project, binding: this.binding, sourceHash: this.store.expectedHash });
      this.lastSidecarSnapshot = await writeSnapshot(target, data, this.lastSidecarSnapshot);
    }
  }
  reviewWarnings(project, payload, options = {}, knownContentHash) {
    const chosen = options.token ? this.targets.get(options.token) : null;
    const format = chosen?.format || this.binding?.format || 'wraiter';
    if (format === 'wraiter' || (!chosen && this.binding?.contentHash === (knownContentHash ?? contentHash(project)))) return [];
    const warnings = !chosen && this.binding?.fidelity?.requiresReview && !this.binding.reviewed ? this.binding.fidelity.warnings || ['Some document features cannot be retained in this format.'] : [];
    const acknowledged = !chosen ? this.binding?.reviewedLossWarnings || [] : [];
    return [...new Set([...warnings, ...(payload?.lossWarnings || []).filter(warning => !acknowledged.includes(warning))])];
  }
  async persist(project, payload, options = {}, serialized = validatedProjectJSON(project)) {
    if (this.store.project && this.store.project.id !== project.id) throw new Error('This save belongs to another document.');
    const chosen = options.token ? this.targets.get(options.token) : null;
    if (options.token && !chosen) throw new Error('Choose the save destination again.');
    const target = chosen?.path || this.store.currentPath, format = chosen?.format || this.binding?.format || 'wraiter';
    if (!target || format === 'wraiter') {
      const previousBinding = this.binding;
      // A format change cannot pass a native binary path into the JSON writer.
      // Keep the selected destination fingerprint through recovery staging and replacement.
      const result = await this.store.persist(project, target, Boolean(chosen), { serialized, expectedTargetHash: chosen?.expectedHash });
      this.binding = null; if (chosen) this.targets.delete(options.token);
      return { ...result, binding: null, previousFormat: previousBinding?.format };
    }
    await this.store.writeRecovery(project, this.store.currentPath, this.store.expectedHash);
    // This save owns its IPC snapshot. Reuse its fingerprint within this
    // operation, but never cache it across saves where content may change.
    let currentContentHash;
    const fingerprint = () => currentContentHash ??= contentHash(project);
    const unchanged = !chosen && this.binding?.contentHash === fingerprint();
    let originalBackup = !chosen ? this.binding?.originalBackup : null;
    let actual = null, originalBytes;
    try {
      if (!unchanged && payload && !originalBackup) {
        originalBytes = await readLimited(target, MAX_NATIVE_BYTES);
        actual = hash(originalBytes);
      } else actual = await hashFile(target, MAX_NATIVE_BYTES);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (actual !== (chosen ? chosen.expectedHash : this.store.expectedHash)) throw new Error('This file changed outside WRAITER. Your edits are safe in recovery. Refresh from disk or locate the file to load it, or save a copy to keep both versions.');
    if (this.reviewWarnings(project, payload, options, currentContentHash).length && !options.reviewed) {
      await this.saveSidecar(project); return { path: target, binding: this.binding, recoveryOnly: true, needsReview: true };
    }
    if (!unchanged && !payload) { await this.saveSidecar(project); return { path: target, binding: this.binding, recoveryOnly: true }; }
    if (!unchanged) {
      if (payload.format !== format) throw new Error('The encoded document does not match its file format.');
      const binary = ['odt', 'docx'].includes(format);
      const encodedBytes = payload.data instanceof Uint8Array || payload.data instanceof ArrayBuffer;
      if (binary ? !encodedBytes : !(encodedBytes || typeof payload.data === 'string')) throw new Error('Invalid encoded document.');
      // Renderer codecs may deliberately preserve UTF-16, BOM and line endings.
      // Converting their bytes to a UTF-8 string would corrupt a native text file.
      const data = encodedBytes ? Buffer.from(payload.data) : Buffer.from(payload.data, 'utf8');
      if (data.length > MAX_NATIVE_BYTES || (binary && data.subarray(0, 2).toString() !== 'PK')) throw new Error('Invalid or oversized office document.');
      if (originalBytes) {
        originalBackup = path.join(this.directory, 'Format originals', `${actual}.${format}`);
        await fs.mkdir(path.dirname(originalBackup), { recursive: true });
        try { await fs.writeFile(originalBackup, originalBytes, { flag: 'wx' }); } catch (error) { if (error.code !== 'EEXIST') throw error; }
      }
      const nextHash = hash(data);
      if (actual !== nextHash) await atomicWrite(target, data, true, { expectedHash: actual, maxBytes: MAX_NATIVE_BYTES });
      this.binding = { path: target, format, contentHash: fingerprint(), fidelity: chosen ? {} : this.binding?.fidelity || {}, reviewed: true, reviewedLossWarnings: [...new Set([...(chosen ? [] : this.binding?.reviewedLossWarnings || []), ...(payload.lossWarnings || [])])], originalBackup };
      await this.store.writeRecovery(project, target, nextHash);
    }
    await this.saveSidecar(project);
    if (chosen) this.targets.delete(options.token);
    return { path: target, binding: this.binding, savedAt: new Date().toISOString() };
  }
}
module.exports = { DocumentFiles, FORMATS, formatOf, contentHash, sourceSizeLimit };
