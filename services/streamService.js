const fs = require("fs");
const path = require("path");
const { pipeline } = require("stream/promises");

const CHUNK_SIZE = 1024 * 1024; 

const MIME_TYPES = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
};

function getMimeType(filename) {
  const ext = path.extname(filename).toLowerCase();
  return MIME_TYPES[ext] || "application/octet-stream";
}

function parseRange(rangeHeader, fileSize) {
  const match = /^bytes=(\d+)-(\d*)$/.exec(String(rangeHeader).trim());

  if (!match) {
    return null;
  }

  const start = Number(match[1]);
  const requestedEnd = match[2] ? Number(match[2]) : start + CHUNK_SIZE - 1;
  const end = Math.min(requestedEnd, fileSize - 1);

  if (start >= fileSize || start > end) {
    return null;
  }

  return { start, end };
}

async function streamMedia(req, res, filePath, filename) {
  const stat = await fs.promises.stat(filePath);
  const fileSize = stat.size;
  const mimeType = getMimeType(filename);
  const rangeHeader = req.headers.range;

  let start = 0;
  let end = fileSize - 1;
  let status = 200;

  if (rangeHeader) {
    const range = parseRange(rangeHeader, fileSize);

    if (!range) {
      res.writeHead(416, {
        "Content-Range": `bytes */${fileSize}`,
      });
      res.end();
      return;
    }

    start = range.start;
    end = range.end;
    status = 206;
  }

  const contentLength = end - start + 1;

  const headers = {
    "Content-Type": mimeType,
    "Accept-Ranges": "bytes",
    "Content-Length": contentLength,
  };

  if (status === 206) {
    headers["Content-Range"] = `bytes ${start}-${end}/${fileSize}`;
  }

  res.writeHead(status, headers);

  const stream = fs.createReadStream(filePath, { start, end });

  const onClose = () => {
    if (!stream.destroyed) {
      stream.destroy();
    }
  };

  res.on("close", onClose);

  try {
    await pipeline(stream, res);
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({ error: "Ошибка потоковой передачи" });
    }
  } finally {
    res.off("close", onClose);
  }
}

module.exports = { streamMedia, getMimeType };