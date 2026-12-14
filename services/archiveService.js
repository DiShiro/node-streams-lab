const fs = require("fs");
const path = require("path");
const archiver = require("archiver");
const { resolveSafeFile } = require("./pathSafety");

async function listDirectoryFiles(baseDir) {
  const entries = await fs.promises.readdir(baseDir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    if (!entry.isFile()) {
      continue;
    }

    const fullPath = path.join(baseDir, entry.name);
    const stat = await fs.promises.stat(fullPath);

    files.push({
      name: entry.name,
      size: stat.size,
    });
  }

  files.sort((a, b) => a.name.localeCompare(b.name));
  return files;
}

function normalizeFilesQuery(queryFiles) {
  if (!queryFiles) {
    return [];
  }

  if (Array.isArray(queryFiles)) {
    return queryFiles.filter(
      (item) => typeof item === "string" && item.trim()
    );
  }

  if (typeof queryFiles === "string" && queryFiles.trim()) {
    return [queryFiles];
  }

  return [];
}

async function validateSelectedFiles(baseDir, requestedNames) {
  const names = normalizeFilesQuery(requestedNames);

  if (names.length === 0) {
    return { error: { status: 400, message: "Не выбран ни один файл" } };
  }

  const validated = [];

  for (const rawName of names) {
    const safePath = resolveSafeFile(baseDir, rawName);

    if (!safePath) {
      return {
        error: { status: 400, message: `Недопустимое имя файла: ${rawName}` },
      };
    }

    let stat;

    try {
      stat = await fs.promises.stat(safePath);
    } catch {
      return {
        error: { status: 404, message: `Файл не найден: ${rawName}` },
      };
    }

    if (!stat.isFile()) {
      return {
        error: { status: 400, message: `Не является файлом: ${rawName}` },
      };
    }

    validated.push({
      name: path.basename(safePath),
      fullPath: safePath,
      size: stat.size,
    });
  }

  return { files: validated };
}

function sendZipArchive(res, files) {
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", 'attachment; filename="bundle.zip"');

  const archive = archiver("zip", { zlib: { level: 9 } });
  let aborted = false;

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      archive.off("error", onError);
      res.off("finish", onFinish);
      res.off("close", onClose);
    };

    const onFinish = () => {
      cleanup();
      resolve();
    };

    const onClose = () => {
      cleanup();

      if (res.writableEnded) {
        resolve();
        return;
      }

      if (!aborted) {
        aborted = true;
        archive.abort();
        reject(new Error("Соединение прервано клиентом"));
      }
    };

    const onError = (err) => {
      cleanup();
      console.error("Ошибка архивации:", err);

      if (!res.headersSent) {
        res.status(500).json({ error: "Ошибка сборки архива" });
      } else if (!res.writableEnded) {
        res.end();
      }

      reject(err);
    };

    archive.on("error", onError);
    res.on("finish", onFinish);
    res.on("close", onClose);

    archive.pipe(res);

    for (const file of files) {
      archive.file(file.fullPath, { name: file.name });
    }

    const manifestLines = [
      `Архив собран: ${new Date().toISOString()}`,
      `Количество файлов: ${files.length}`,
      "Список файлов:",
      ...files.map((file) => `- ${file.name} (${file.size} байт)`),
    ];

    archive.append(manifestLines.join("\n") + "\n", {
      name: "manifest.txt",
    });

    archive.finalize().catch(onError);
  });
}

module.exports = {
  listDirectoryFiles,
  validateSelectedFiles,
  sendZipArchive,
};