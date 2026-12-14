const fs = require("fs");
const path = require("path");
const express = require("express");
const { resolveSafeFile } = require("./services/pathSafety");
const { streamMedia } = require("./services/streamService");
const {
  listDirectoryFiles,
  validateSelectedFiles,
  sendZipArchive,
} = require("./services/archiveService");

const app = express();

const PUBLIC_DIR = path.join(__dirname, "public");
const MEDIA_DIR = path.join(__dirname, "media");
const FILES_DIR = path.join(__dirname, "files");

const PORT = Number(process.env.PORT) || 4000;

app.use(express.static(PUBLIC_DIR));

app.get("/api/media", async (req, res) => {
  try {
    const files = await listDirectoryFiles(MEDIA_DIR);
    res.json(files);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Не удалось прочитать список медиафайлов" });
  }
});

app.get("/api/files", async (req, res) => {
  try {
    const files = await listDirectoryFiles(FILES_DIR);
    res.json(files);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Не удалось прочитать список файлов" });
  }
});

app.get("/api/archive", async (req, res) => {
  try {
    const validation = await validateSelectedFiles(FILES_DIR, req.query.files);

    if (validation.error) {
      return res
        .status(validation.error.status)
        .json({ error: validation.error.message });
    }

    await sendZipArchive(res, validation.files);
  } catch (err) {
    console.error(err);

    if (!res.headersSent) {
      res.status(500).json({ error: "Ошибка архивации" });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
});

app.get("/api/stream/:filename", async (req, res) => {
  try {
    const safePath = resolveSafeFile(MEDIA_DIR, req.params.filename);

    if (!safePath) {
      return res.status(400).json({ error: "Недопустимое имя файла" });
    }

    let stat;

    try {
      stat = await fs.promises.stat(safePath);
    } catch {
      return res.status(404).json({ error: "Файл не найден" });
    }

    if (!stat.isFile()) {
      return res.status(404).json({ error: "Файл не найден" });
    }

    await streamMedia(req, res, safePath, path.basename(safePath));
  } catch (err) {
    console.error(err);

    if (!res.headersSent) {
      res.status(500).json({ error: "Ошибка сервера" });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
});

app.use((req, res) => {
  res.status(404).json({ error: "Маршрут не найден" });
});

app.listen(PORT, () => {
  console.log(`Сервер запущен: http://localhost:${PORT}`);
});