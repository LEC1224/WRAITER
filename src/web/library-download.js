export async function exportLibrary(options) {
  const day = new Date(), date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`, filename = `WRAITER Library - ${date}.zip`;
  options.signal?.throwIfAborted();
  let writable;
  if (typeof window.showSaveFilePicker === 'function') {
    // Opening the picker must retain transient activation from the original click,
    // including the very first download on a slow connection.
    const handle = await window.showSaveFilePicker({ suggestedName: filename, types: [{ description: 'ZIP archive', accept: { 'application/zip': ['.zip'] } }] });
    writable = await handle.createWritable();
  }
  const parts = [];
  try {
    const { writeLibraryArchive } = await import('./library-export.js');
    options.signal?.throwIfAborted();
    const result = await writeLibraryArchive(options, chunk => writable ? writable.write(chunk) : parts.push(chunk));
    options.signal?.throwIfAborted();
    if (writable) await writable.close();
    else {
      const blob = new Blob(parts, { type: 'application/zip' }), url = URL.createObjectURL(blob), link = document.createElement('a'); parts.length = 0;
      link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    return { filename, ...result, streamed: Boolean(writable) };
  } catch (error) { parts.length = 0; await writable?.abort().catch(() => {}); throw error; }
}
