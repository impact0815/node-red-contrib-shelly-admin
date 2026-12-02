"use strict";

/**
 * Small deterministic ZIP writer/reader for release artifacts.
 *
 * Uses only Node.js built-ins so native Windows, Linux, and macOS builds do not
 * depend on zip, unzip, PowerShell archive cmdlets, WSL, 7-Zip, or Git Bash.
 * Archive names are UTF-8, forward-slash separated, sorted, traversal-safe, and
 * timestamped at the ZIP epoch for reproducible output.
 */

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const LOCAL_FILE_HEADER = 0x04034b50;
const CENTRAL_DIRECTORY_HEADER = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const UTF8_FLAG = 0x0800;
const ZIP_EPOCH_DATE = 0x0021; // 1980-01-01
const ZIP_EPOCH_TIME = 0x0000;
const MAX_UINT16 = 0xffff;
const MAX_UINT32 = 0xffffffff;

function createZipArchive({ sourceDirectory, rootName, outputFile }) {
  if (!sourceDirectory || !rootName || !outputFile) throw new TypeError("sourceDirectory, rootName and outputFile are required");
  const safeRoot = safeArchiveRoot(rootName);
  const source = path.resolve(sourceDirectory);
  const stat = fs.lstatSync(source);
  if (!stat.isDirectory()) throw new Error(`ZIP source is not a directory: ${source}`);
  const entries = collectEntries(source, safeRoot);
  if (entries.length > MAX_UINT16) throw new Error("ZIP64 is not supported: too many entries");

  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    if (name.length > MAX_UINT16) throw new Error(`ZIP entry name is too long: ${entry.name}`);
    const data = entry.directory ? Buffer.alloc(0) : fs.readFileSync(entry.source);
    const compressed = entry.directory ? data : zlib.deflateRawSync(data, { level: 9 });
    const checksum = crc32(data);
    assertClassicZipSize(name.length, data.length, compressed.length, localOffset);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(LOCAL_FILE_HEADER, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(UTF8_FLAG, 6);
    local.writeUInt16LE(entry.directory ? 0 : 8, 8);
    local.writeUInt16LE(ZIP_EPOCH_TIME, 10);
    local.writeUInt16LE(ZIP_EPOCH_DATE, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(CENTRAL_DIRECTORY_HEADER, 0);
    central.writeUInt16LE((3 << 8) | 20, 4); // Unix creator, ZIP 2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(UTF8_FLAG, 8);
    central.writeUInt16LE(entry.directory ? 0 : 8, 10);
    central.writeUInt16LE(ZIP_EPOCH_TIME, 12);
    central.writeUInt16LE(ZIP_EPOCH_DATE, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    const unixMode = entry.directory ? 0o040755 : entry.mode;
    central.writeUInt32LE(((unixMode & 0xffff) << 16 | (entry.directory ? 0x10 : 0)) >>> 0, 38);
    central.writeUInt32LE(localOffset, 42);
    centralParts.push(central, name);

    localOffset += local.length + name.length + compressed.length;
  }

  const centralSize = centralParts.reduce((total, item) => total + item.length, 0);
  assertClassicZipSize(0, centralSize, 0, localOffset);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END_OF_CENTRAL_DIRECTORY, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(localOffset, 16);
  end.writeUInt16LE(0, 20);

  fs.mkdirSync(path.dirname(path.resolve(outputFile)), { recursive: true });
  fs.writeFileSync(outputFile, Buffer.concat([...localParts, ...centralParts, end]));
  const verification = readZipArchive(outputFile);
  if (verification.length !== entries.length) throw new Error("ZIP verification entry count mismatch");
  return verification.map((entry) => entry.name);
}

function readZipArchive(file) {
  const archive = fs.readFileSync(file);
  const endOffset = findEndOfCentralDirectory(archive);
  const entryCount = archive.readUInt16LE(endOffset + 10);
  const centralSize = archive.readUInt32LE(endOffset + 12);
  const centralOffset = archive.readUInt32LE(endOffset + 16);
  if (centralOffset + centralSize > endOffset) throw new Error("Invalid ZIP central directory bounds");

  const entries = [];
  const names = new Set();
  let offset = centralOffset;
  for (let index = 0; index < entryCount; index += 1) {
    assertBounds(archive, offset, 46, "central directory header");
    if (archive.readUInt32LE(offset) !== CENTRAL_DIRECTORY_HEADER) throw new Error("Invalid ZIP central directory signature");
    const flags = archive.readUInt16LE(offset + 8);
    const method = archive.readUInt16LE(offset + 10);
    const checksum = archive.readUInt32LE(offset + 16);
    const compressedSize = archive.readUInt32LE(offset + 20);
    const size = archive.readUInt32LE(offset + 24);
    const nameLength = archive.readUInt16LE(offset + 28);
    const extraLength = archive.readUInt16LE(offset + 30);
    const commentLength = archive.readUInt16LE(offset + 32);
    const externalAttributes = archive.readUInt32LE(offset + 38);
    const localOffset = archive.readUInt32LE(offset + 42);
    assertBounds(archive, offset + 46, nameLength + extraLength + commentLength, "central directory entry");
    const name = archive.subarray(offset + 46, offset + 46 + nameLength).toString(flags & UTF8_FLAG ? "utf8" : "latin1");
    validateArchiveName(name);
    if (names.has(name)) throw new Error(`Duplicate ZIP entry: ${name}`);
    names.add(name);
    if (flags & 0x0001) throw new Error(`Encrypted ZIP entries are not supported: ${name}`);
    if (![0, 8].includes(method)) throw new Error(`Unsupported ZIP compression method ${method}: ${name}`);

    assertBounds(archive, localOffset, 30, "local file header");
    if (archive.readUInt32LE(localOffset) !== LOCAL_FILE_HEADER) throw new Error(`Invalid local ZIP header: ${name}`);
    const localNameLength = archive.readUInt16LE(localOffset + 26);
    const localExtraLength = archive.readUInt16LE(localOffset + 28);
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    assertBounds(archive, dataOffset, compressedSize, `compressed data for ${name}`);
    const compressed = archive.subarray(dataOffset, dataOffset + compressedSize);
    const data = method === 0 ? Buffer.from(compressed) : zlib.inflateRawSync(compressed);
    if (data.length !== size) throw new Error(`ZIP size mismatch: ${name}`);
    if (crc32(data) !== checksum) throw new Error(`ZIP CRC mismatch: ${name}`);
    const directory = name.endsWith("/");
    if (directory && data.length) throw new Error(`ZIP directory contains data: ${name}`);
    entries.push({
      name,
      directory,
      data,
      mode: (externalAttributes >>> 16) & 0xffff,
      compressedSize,
      size
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  if (offset !== centralOffset + centralSize) throw new Error("ZIP central directory size mismatch");
  return entries;
}

function extractZipArchive(file, destination) {
  const root = path.resolve(destination);
  fs.mkdirSync(root, { recursive: true });
  const entries = readZipArchive(file);
  for (const entry of entries) {
    const relative = entry.name.slice(0, entry.directory ? -1 : undefined);
    const target = safeExtractionTarget(root, relative);
    if (entry.directory) {
      fs.mkdirSync(target, { recursive: true });
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, entry.data);
    if (process.platform !== "win32" && entry.mode) fs.chmodSync(target, entry.mode & 0o777);
  }
  return entries.map((entry) => entry.name);
}

function collectEntries(source, rootName) {
  const entries = [{ name: `${rootName}/`, source, directory: true, mode: 0o040755 }];
  visit(source, rootName, entries);
  return entries;
}

function visit(directory, archiveDirectory, entries) {
  const children = fs.readdirSync(directory, { withFileTypes: true }).sort((left, right) => compareNames(left.name, right.name));
  for (const child of children) {
    const source = path.join(directory, child.name);
    const stat = fs.lstatSync(source);
    if (stat.isSymbolicLink()) throw new Error(`Refusing to archive symbolic link: ${source}`);
    const safeName = safePathSegment(child.name);
    const archiveName = `${archiveDirectory}/${safeName}`;
    if (stat.isDirectory()) {
      entries.push({ name: `${archiveName}/`, source, directory: true, mode: stat.mode });
      visit(source, archiveName, entries);
    } else if (stat.isFile()) {
      entries.push({ name: archiveName, source, directory: false, mode: stat.mode });
    } else {
      throw new Error(`Refusing to archive non-file entry: ${source}`);
    }
  }
}

function safeArchiveRoot(value) {
  const normalized = String(value).replace(/\\/g, "/").replace(/\/+$/g, "");
  if (!normalized || normalized.includes("/") || normalized === "." || normalized === ".." || /^[A-Za-z]:/.test(normalized)) throw new Error(`Unsafe ZIP root name: ${value}`);
  return safePathSegment(normalized);
}

function compareNames(left, right) {
  const leftFolded = left.toLowerCase();
  const rightFolded = right.toLowerCase();
  if (leftFolded < rightFolded) return -1;
  if (leftFolded > rightFolded) return 1;
  return left < right ? -1 : left > right ? 1 : 0;
}

function safePathSegment(value) {
  const segment = String(value);
  if (!segment || segment === "." || segment === ".." || /[\\/\0]/.test(segment)) throw new Error(`Unsafe ZIP path segment: ${value}`);
  return segment;
}

function validateArchiveName(name) {
  if (!name || name.includes("\0") || name.includes("\\") || name.startsWith("/") || /^[A-Za-z]:/.test(name)) throw new Error(`Unsafe ZIP entry path: ${name}`);
  const parts = name.split("/").filter(Boolean);
  if (!parts.length || parts.some((part) => part === "." || part === "..")) throw new Error(`Unsafe ZIP entry path: ${name}`);
}

function safeExtractionTarget(root, relative) {
  validateArchiveName(relative);
  const target = path.resolve(root, ...relative.split("/"));
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) throw new Error(`ZIP entry escapes destination: ${relative}`);
  return target;
}

function findEndOfCentralDirectory(archive) {
  if (archive.length < 22) throw new Error("ZIP end-of-central-directory record not found");
  const minimum = Math.max(0, archive.length - 22 - MAX_UINT16);
  for (let offset = archive.length - 22; offset >= minimum; offset -= 1) {
    if (archive.readUInt32LE(offset) === END_OF_CENTRAL_DIRECTORY) {
      const commentLength = archive.readUInt16LE(offset + 20);
      if (offset + 22 + commentLength === archive.length) return offset;
    }
  }
  throw new Error("ZIP end-of-central-directory record not found");
}

function assertBounds(buffer, offset, length, label) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 || offset + length > buffer.length) {
    throw new Error(`Invalid ZIP ${label} bounds`);
  }
}

function assertClassicZipSize(...values) {
  if (values.some((value) => !Number.isSafeInteger(value) || value < 0 || value > MAX_UINT32)) throw new Error("ZIP64 is not supported for this release artifact");
}

const CRC_TABLE = Array.from({ length: 256 }, (_value, index) => {
  let current = index;
  for (let bit = 0; bit < 8; bit += 1) current = current & 1 ? 0xedb88320 ^ (current >>> 1) : current >>> 1;
  return current >>> 0;
});

function crc32(buffer) {
  let value = 0xffffffff;
  for (const byte of buffer) value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function main(args = process.argv.slice(2)) {
  if (args[0] !== "verify" || args.length < 2) {
    console.error("Usage: node tools/zip-archive.js verify <archive.zip> [archive.zip ...]");
    process.exitCode = 2;
    return;
  }
  for (const file of args.slice(1)) {
    const entries = readZipArchive(file);
    console.log(`${file}: OK (${entries.length} entries)`);
  }
}

if (require.main === module) main();

module.exports = { createZipArchive, crc32, extractZipArchive, main, readZipArchive };
