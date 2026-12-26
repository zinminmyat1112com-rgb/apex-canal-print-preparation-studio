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
let spreadCounter = 0;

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
    spreadCounter = 0;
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
        spreadId: details.spreadId || null,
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
    const spreadId = ++spreadCounter;

    const leftWidth = Math.max(1, Math.floor(width * position / 100));
    const rightWidth = Math.max(1, width - leftWidth);

    const rightCanvas = cropPage(img, leftWidth, 0, rightWidth, height);
    const leftCanvas = cropPage(img, 0, 0, leftWidth, height);
    const direction = document.getElementById("readingDirection").value;

    const right = await makePageFromCanvas(rightCanvas, {
        sourceType: "spread",
        spreadId,
        side: "right",
        name: `${meta.name || "Spread"} - Right`,
        sourceImage: img,
        sourceWidth: width,
        sourceHeight: height
    });

    const left = await makePageFromCanvas(leftCanvas, {
        sourceType: "spread",
        spreadId,
        side: "left",
        name: `${meta.name || "Spread"} - Left`,
        sourceImage: img,
        sourceWidth: width,
        sourceHeight: height
    });

    if (direction === "rtl") {
        processedPages.push(right, left);
    } else {
        processedPages.push(left, right);
    }
}

async function realignAutoBlanks() {
    const contentPages = [];

    for (const page of processedPages) {
        if (page.autoInserted) {
            revokePageUrl(page);
        } else {
            contentPages.push(page);
        }
    }

    const aligned = [];

    for (let i = 0; i < contentPages.length; i++) {
        const page = contentPages[i];
        const next = contentPages[i + 1];
        const isSpreadPair =
            page.sourceType === "spread" &&
            next &&
            next.sourceType === "spread" &&
            page.spreadId &&
            page.spreadId === next.spreadId;

        if (isSpreadPair) {
            // 1-2 back-to-back printing: facing spreads must land on 2-3, 4-5, 6-7...
            // So the page count before every spread must be odd (1, 3, 5...).
            if (aligned.length % 2 === 0) {
                const blank = await createBlankPage(page.width, page.height);
                blank.autoInserted = true;
                aligned.push(blank);
            }

            aligned.push(page, next);
            i++;
        } else {
            aligned.push(page);
        }
    }

    processedPages = aligned;
}

async function processPdf(file) {
    if (!window.pdfjsLib) {
        throw new Error("PDF.js did not load. Check your internet connection.");
    }

    pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

    const bytes = new Uint8Array(await file.arrayBuffer());
    const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;

    try {
        for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
            const pdfPage = await pdf.getPage(pageNo);
            const viewport = pdfPage.getViewport({ scale: 2 });

            const canvas = document.createElement("canvas");
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);

            await pdfPage.render({
                canvasContext: canvas.getContext("2d"),
                viewport
            }).promise;

            pdfPage.cleanup();

            const blob = await canvasToBlob(canvas, "image/png");
            await addImageBlob(
                blob,
                `${file.name} - ${String(pageNo).padStart(3, "0")}.png`
            );
        }
    } finally {
        await pdf.destroy();
    }
}

async function processArchive(file) {
    if (typeof JSZip === "undefined") {
        throw new Error("JSZip did not load. Check your internet connection.");
    }

    const zip = await JSZip.loadAsync(file);
    const entries = Object.values(zip.files)
        .filter(entry => {
            const baseName = entry.name.split("/").pop();
            return !entry.dir &&
                !entry.name.startsWith("__MACOSX/") &&
                !baseName.startsWith("._") &&
                IMAGE_EXTENSIONS.test(baseName);
        })
        .sort((a, b) => naturalSort(a.name, b.name));

    for (const entry of entries) {
        const blob = await entry.async("blob");
        await addImageBlob(blob, entry.name.split("/").pop());
    }
}

processBtn.addEventListener("click", async () => {
    if (!selectedFiles.length) {
        alert("Please select files first.");
        return;
    }

    processBtn.disabled = true;
    processBtn.textContent = "Processing...";
    exportBtn.disabled = true;

    clearProcessedPages();
    splitControl.hidden = true;

    const sortedFiles = [...selectedFiles].sort((a, b) =>
        naturalSort(a.name, b.name)
    );

    try {
        for (const file of sortedFiles) {
            if (isImageFile(file)) {
                await addImageFile(file);
            } else if (PDF_EXT.test(file.name) || file.type === "application/pdf") {
                await processPdf(file);
            } else if (ARCHIVE_EXT.test(file.name) || (file.type && file.type.includes("zip"))) {
                await processArchive(file);
            } else {
                console.warn("Skipped unsupported file:", file.name);
            }
        }

        await realignAutoBlanks();
        renderPreview();

        if (!processedPages.length) {
            alert("No supported pages found. Check the file types and browser image support.");
        }
    } catch (error) {
        console.error(error);
        alert(`Processing failed: ${error.message}`);
    } finally {
        processBtn.disabled = false;
        processBtn.textContent = "Process Files";
    }
});

async function rebuildExistingSplits() {
    const token = ++splitRebuildToken;
    const spreadGroups = [];

    for (let i = 0; i < processedPages.length; i++) {
        const page = processedPages[i];

        if (page.sourceType === "spread" && page.sourceImage) {
            let group = spreadGroups.find(g => g.image === page.sourceImage);

            if (!group) {
                group = {
                    image: page.sourceImage,
                    indexes: []
                };
                spreadGroups.push(group);
            }

            group.indexes.push(i);
        }
    }

    for (const group of spreadGroups) {
        if (token !== splitRebuildToken) return;

        const width = group.image.naturalWidth || group.image.width;
        const height = group.image.naturalHeight || group.image.height;

        const leftWidth = Math.max(1, Math.floor(width * splitPosition / 100));
        const rightWidth = Math.max(1, width - leftWidth);

        const rightCanvas = cropPage(group.image, leftWidth, 0, rightWidth, height);
        const leftCanvas = cropPage(group.image, 0, 0, leftWidth, height);

        for (const index of group.indexes) {
            const page = processedPages[index];
            if (!page) continue;

            const canvas = page.side === "right" ? rightCanvas : leftCanvas;
            const blob = await canvasToBlob(canvas, "image/png");

            if (token !== splitRebuildToken) return;

            revokePageUrl(page);
            page.blob = blob;
            page.objectUrl = URL.createObjectURL(blob);
            page.width = canvas.width;
            page.height = canvas.height;
        }
    }

    if (token === splitRebuildToken) {
        renderPreview();
    }
}

function renderPreview() {
    pageGrid.innerHTML = "";

    if (!processedPages.length) {
        pageGrid.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">▤</div>
                <p>Your manga pages will appear here.</p>
            </div>
        `;
    }

    processedPages.forEach((page, index) => {
        const card = document.createElement("div");
        card.className = "page-card";

        const info = document.createElement("div");
        info.className = "page-info";

        const title = document.createElement("strong");
        title.textContent = `Page ${String(index + 1).padStart(3, "0")}`;
        info.appendChild(title);

        if (page.type === "blank" || page.sourceType === "spread") {
            const badge = document.createElement("span");
            badge.className = "page-badge";
            badge.textContent = page.type === "blank"
                ? (page.autoInserted ? "AUTO BLANK" : "BLANK")
                : `SPLIT ${String(page.side || "").toUpperCase()}`;
            info.appendChild(badge);
        }

        const wrapper = document.createElement("div");
        wrapper.className = "page-img-wrapper";

        const image = document.createElement("img");
        image.src = page.objectUrl;
        image.alt = `Page ${index + 1}`;
        image.className = "page-image";
        wrapper.appendChild(image);

        const actions = document.createElement("div");
        actions.className = "card-actions";

        const insertButton = document.createElement("button");
        insertButton.type = "button";
        insertButton.textContent = "+ Blank";
        insertButton.addEventListener("click", () => insertBlankAt(index));
        actions.appendChild(insertButton);

        if (!page.autoInserted) {
            const deleteButton = document.createElement("button");
            deleteButton.type = "button";
            deleteButton.className = "del-btn";
            deleteButton.textContent = "Delete";
            deleteButton.addEventListener("click", () => deletePage(index));
            actions.appendChild(deleteButton);
        }

        card.append(info, wrapper, actions);
        pageGrid.appendChild(card);
    });

    totalCount.textContent = `${processedPages.length} PAGES`;

    blankCounter = processedPages.filter(page => page.type === "blank").length;
    blankCount.textContent = `Blank pages: ${blankCounter}`;

    exportBtn.disabled = processedPages.length === 0;
    splitControl.hidden = !processedPages.some(
        page => page.sourceType === "spread"
    );
}

async function insertBlankAt(index) {
    const refPage = processedPages[index] || {
        width: 1200,
        height: 1750
    };

    const blank = await createBlankPage(refPage.width, refPage.height);
    processedPages.splice(index, 0, blank);
    await realignAutoBlanks();
    renderPreview();
}

async function deletePage(index) {
    const [removed] = processedPages.splice(index, 1);
    revokePageUrl(removed);
    await realignAutoBlanks();
    renderPreview();
}

async function exportZipOrCbz(format) {
    if (typeof JSZip === "undefined") {
        throw new Error("JSZip library is unavailable.");
    }

    const zip = new JSZip();
    const folder = zip.folder("manga_print_pages");

    for (let i = 0; i < processedPages.length; i++) {
        const page = processedPages[i];
        const blob = page.blob;
        const extension = EXTENSION_BY_MIME[blob.type] || "png";

        folder.file(
            `${String(i + 1).padStart(4, "0")}.${extension}`,
            blob
        );
    }

    const content = await zip.generateAsync({ type: "blob" });
    downloadBlob(content, `manga_print_pages.${format}`);
}

async function getPdfImageData(page) {
    const mime = page.blob?.type || "";

    if (mime === "image/jpeg") {
        return { dataUrl: await readAsDataURL(page.blob), format: "JPEG" };
    }

    if (mime === "image/png") {
        return { dataUrl: await readAsDataURL(page.blob), format: "PNG" };
    }

    // Convert WebP, AVIF, BMP, TIFF, etc. to PNG for jsPDF compatibility
    const img = await loadImage(page.objectUrl);
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    canvas.getContext("2d").drawImage(img, 0, 0);

    return { dataUrl: canvas.toDataURL("image/png"), format: "PNG" };
}

async function exportPdf() {
    if (!window.jspdf || !window.jspdf.jsPDF) {
        throw new Error("PDF export library did not load. Check your internet connection.");
    }

    const { jsPDF } = window.jspdf;
    let doc = null;

    for (let i = 0; i < processedPages.length; i++) {
        const page = processedPages[i];
        const widthPt = page.width * 72 / 300;
        const heightPt = page.height * 72 / 300;
        const orientation = page.width >= page.height ? "landscape" : "portrait";

        const { dataUrl, format } = await getPdfImageData(page);

        if (!doc) {
            doc = new jsPDF({
                orientation,
                unit: "pt",
                format: [widthPt, heightPt],
                compress: true
            });
        } else {
            doc.addPage([widthPt, heightPt], orientation);
        }

        doc.addImage(
            dataUrl,
            format,
            0,
            0,
            widthPt,
            heightPt,
            undefined,
            "FAST"
        );
    }

    if (doc) {
        doc.save("manga_print_pages.pdf");
    }
}

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1500);
}

exportBtn.addEventListener("click", async () => {
    if (!processedPages.length) return;

    exportBtn.disabled = true;
    const originalText = exportBtn.textContent;
    exportBtn.textContent = "Preparing export...";

    try {
        const format = document.getElementById("exportFormat").value;

        if (format === "pdf") {
            await exportPdf();
        } else {
            await exportZipOrCbz(format);
        }
    } catch (error) {
        console.error(error);
        alert(`Export failed: ${error.message}`);
    } finally {
        exportBtn.disabled = processedPages.length === 0;
        exportBtn.textContent = originalText;
    }
});

splitValue.textContent = `${splitPosition}%`;
renderPreview();
