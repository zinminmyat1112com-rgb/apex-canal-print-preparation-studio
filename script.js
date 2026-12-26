"use strict";

const splitControl = document.getElementById("splitControl");
const splitSlider = document.getElementById("splitSlider");
const splitValue = document.getElementById("splitValue");
const fileInput = document.getElementById("fileInput");
const fileInfo = document.getElementById("fileInfo");
const pageGrid = document.getElementById("pageGrid");
const totalCount = document.getElementById("totalCount");
const blankCount = document.getElementById("blankCount");
const processBtn = document.getElementById("processBtn");
const exportBtn = document.getElementById("exportBtn");
const uploadBox = document.getElementById("uploadBox");

let selectedFiles = [];
let processedPages = [];
let splitPosition = 50;
let blankCounter = 0;

let splitDebounceTimer = null;
let splitRebuildToken = 0;
const sourceObjectUrls = new Set();

const IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|avif|bmp|tif|tiff)$/i;
const PDF_EXT = /\.pdf$/i;
const ARCHIVE_EXT = /\.(zip|cbz)$/i;

const MIME_BY_EXTENSION = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    avif: "image/avif",
    bmp: "image/bmp",
    tif: "image/tiff",
    tiff: "image/tiff"
};

const EXTENSION_BY_MIME = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/avif": "avif",
    "image/bmp": "bmp",
    "image/tiff": "tiff"
};

function naturalSort(a, b) {
    return a.localeCompare(b, undefined, {
        numeric: true,
        sensitivity: "base"
    });
}

function getMimeFromFilename(filename) {
    const match = String(filename || "").toLowerCase().match(/\.([a-z0-9]+)$/);
    return match ? (MIME_BY_EXTENSION[match[1]] || "") : "";
}

function isImageFile(file) {
    return (file.type && file.type.startsWith("image/")) ||
        IMAGE_EXTENSIONS.test(file.name);
}

function readAsDataURL(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(
            reader.error || new Error("Could not read file")
        );
        reader.readAsDataURL(blob);
    });
}

function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(
            new Error("This image format is not supported by this browser.")
        );
        img.src = src;
    });
}

function canvasToBlob(canvas, type = "image/png") {
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => {
            if (blob) resolve(blob);
            else reject(new Error("Image conversion failed"));
        }, type);
    });
}

function revokePageUrl(page) {
    if (page && page.objectUrl) {
        URL.revokeObjectURL(page.objectUrl);
        page.objectUrl = null;
    }
}

function clearProcessedPages() {
    for (const page of processedPages) {
        revokePageUrl(page);
    }
    for (const url of sourceObjectUrls) {
        URL.revokeObjectURL(url);
    }
    sourceObjectUrls.clear();
    processedPages = [];
    blankCounter = 0;
}

function cropPage(img, sx, sy, sw, sh) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sw));
    canvas.height = Math.max(1, Math.round(sh));

    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
        img,
        sx, sy, sw, sh,
        0, 0, canvas.width, canvas.height
    );

    return canvas;
}

async function makePageFromCanvas(canvas, details = {}) {
    const blob = await canvasToBlob(canvas, "image/png");

    return {
        type: "image",
        sourceType: details.sourceType || "single",
        side: details.side || null,
        name: details.name || "Page",
        blob,
        objectUrl: URL.createObjectURL(blob),
        width: canvas.width,
        height: canvas.height,
        sourceImage: details.sourceImage || null,
        sourceWidth: details.sourceWidth || canvas.width,
        sourceHeight: details.sourceHeight || canvas.height
    };
}

function createBlankCanvas(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width || 1200));
    canvas.height = Math.max(1, Math.round(height || 1750));

    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    return canvas;
}

async function createBlankPage(width, height) {
    const canvas = createBlankCanvas(width || 1200, height || 1750);
    const blob = await canvasToBlob(canvas, "image/png");

    return {
        type: "blank",
        sourceType: "blank",
        name: "Blank Page",
        blob,
        objectUrl: URL.createObjectURL(blob),
        width: canvas.width,
        height: canvas.height
    };
}

function updateFileInfo() {
    fileInfo.textContent = selectedFiles.length
        ? `${selectedFiles.length} file(s) selected: ${selectedFiles.map(f => f.name).join(", ")}`
        : "No files selected";
}

fileInput.addEventListener("change", () => {
    selectedFiles = Array.from(fileInput.files || []);
    updateFileInfo();
});

["dragenter", "dragover"].forEach(eventName => {
    uploadBox.addEventListener(eventName, event => {
        event.preventDefault();
        uploadBox.classList.add("drag-over");
    });
});

uploadBox.addEventListener("dragleave", event => {
    event.preventDefault();
    if (!uploadBox.contains(event.relatedTarget)) {
        uploadBox.classList.remove("drag-over");
    }
});

uploadBox.addEventListener("drop", event => {
    event.preventDefault();
    uploadBox.classList.remove("drag-over");

    const files = Array.from(event.dataTransfer.files || []);
    if (files.length) {
        selectedFiles = files;
        updateFileInfo();
    }
});

splitSlider.addEventListener("input", () => {
    splitPosition = Number(splitSlider.value);
    splitValue.textContent = `${splitPosition}%`;

    clearTimeout(splitDebounceTimer);
    splitDebounceTimer = setTimeout(() => {
        rebuildExistingSplits();
    }, 150);
});

async function addImageBlob(blob, name) {
    const mimeType = blob.type || getMimeFromFilename(name);
    const typedBlob = mimeType && !blob.type
        ? blob.slice(0, blob.size, mimeType)
        : blob;

    const objectUrl = URL.createObjectURL(typedBlob);
    let img;

    try {
        img = await loadImage(objectUrl);
    } catch (error) {
        URL.revokeObjectURL(objectUrl);
        throw error;
    }

    await appendDecodedImage(img, {
        name,
        originalBlob: typedBlob,
        originalObjectUrl: objectUrl
    });
}

async function addImageFile(file) {
    await addImageBlob(file, file.name);
}

function shouldSplitImage(img) {
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    return width > height;
}

async function appendDecodedImage(img, meta) {
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;

    if (shouldSplitImage(img)) {
        if (meta.originalObjectUrl) {
            sourceObjectUrls.add(meta.originalObjectUrl);
        }

        // Insert an auto blank page when the preceding page count is even
        // so dual-page spreads always align on facing pages (2-3, 4-5, ...).
        if (processedPages.length > 0 && processedPages.length % 2 === 0) {
            const blank = await createBlankPage(
                Math.floor(width / 2),
                height
            );
            blank.autoInserted = true;
            processedPages.push(blank);
        }

        await appendSpread(img, meta, splitPosition);
        splitControl.hidden = false;
        return;
    }

    let blob = meta.originalBlob;
    let objectUrl = meta.originalObjectUrl;

    if (!blob) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d").drawImage(img, 0, 0);

        blob = await canvasToBlob(canvas, "image/png");
        objectUrl = URL.createObjectURL(blob);
    } else if (!objectUrl) {
        objectUrl = URL.createObjectURL(blob);
    }

    processedPages.push({
        type: "image",
        sourceType: "single",
        name: meta.name || "Page",
        blob,
        objectUrl,
        width,
        height,
        sourceImage: img,
        sourceWidth: width,
        sourceHeight: height
    });
}

async function appendSpread(img, meta, position) {
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;

    const leftWidth = Math.max(1, Math.floor(width * position / 100));
    const rightWidth = Math.max(1, width - leftWidth);

    const rightCanvas = cropPage(img, leftWidth, 0, rightWidth, height);
    const leftCanvas = cropPage(img, 0, 0, leftWidth, height);
    const direction = document.getElementById("readingDirection").value;

    const right = await makePageFromCanvas(rightCanvas, {
        sourceType: "spread",
        side: "right",
        name: `${meta.name || "Spread"} - Right`,
        sourceImage: img,
        sourceWidth: width,
        sourceHeight: height
    });

    const left = await makePageFromCanvas(leftCanvas, {
        sourceType: "spread",
        side: "left",
        name: `${meta.name || "Spread"} - Left`,
        sourceImage
