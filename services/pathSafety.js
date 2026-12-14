const path = require("path");

function resolveSafeFile(baseDir, filename) {
  if (typeof filename !== "string" || !filename.trim()) {
    return null;
  }

  const cleaned = filename.trim();

  if (cleaned.includes("\0")) {
    return null;
  }

  
  if (path.basename(cleaned) !== cleaned) {
    return null;
  }

  const resolvedBase = path.resolve(baseDir);
  const resolvedFile = path.resolve(resolvedBase, cleaned);

  if (
    resolvedFile !== resolvedBase &&
    !resolvedFile.startsWith(resolvedBase + path.sep)
  ) {
    return null;
  }

  return resolvedFile;
}

module.exports = { resolveSafeFile };