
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

const IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|avif|bmp|tif|tiff)$/i;
const PDF_EXT = /\.pdf$/i;
const ARCHIVE_EXT = /\.(zip|cbz)$/i;

/* =====================================
   BASIC HELPERS
===================================== */

function naturalSort(a, b) {
    return a.localeCompare(b, undefined, {
        numeric: true,
        sensitivity: "base"
    });
}

function isImageFile(file) {
    return (
        (file.type && file.type.startsWith("image/")) ||
        IMAGE_EXTENSIONS.test(file.name)
    );
}

function readAsDataURL(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => resolve(reader.result);
        reader.onerror = () => {
            reject(reader.error || new Error("Could not read file"));
        };

        reader.readAsDataURL(blob);
    });
}

function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();

        img.onload = () => resolve(img);
        img.onerror = () => {
            reject(new Error(
                "This image format is not supported by this browser."
            ));
        };

        img.src = src;
    });
}

function canvasToBlob(canvas, type = "image/png") {
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => {
            if (blob) {
                resolve(blob);
            } else {
                reject(new Error("Image conversion failed"));
            }
        }, type);
    });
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
        dataUrl: await readAsDataURL(blob),
        width: canvas.width,
        height: canvas.height,
        sourceImage: details.sourceImage || null,
        sourceDataUrl: details.sourceDataUrl || null,
        sourceWidth: details.sourceWidth || canvas.width,
        sourceHeight: details.sourceHeight || canvas.height
    };
}

function createBlankCanvas(width, height) {
    const canvas = document.createElement("canvas");

    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));

    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    return canvas;
}

async function createBlankPage(width, height) {
    const canvas = createBlankCanvas(
        width || 1200,
        height || 1750
    );

    const blob = await canvasToBlob(canvas, "image/png");

    return {
        type: "blank",
        sourceType: "blank",
        name: "Blank Page",
        blob,
        dataUrl: await readAsDataURL(blob),
        width: canvas.width,
        height: canvas.height
    };
}

/* =====================================
   FILE INFORMATION
===================================== */

function updateFileInfo() {
    fileInfo.textContent = selectedFiles.length
        ? `${selectedFiles.length} file(s) selected: ${selectedFiles.map(f => f.name).join(", ")}`
        : "No files selected";
}

fileInput.addEventListener("change", () => {
    selectedFiles = Array.from(fileInput.files || []);
    updateFileInfo();
});

/* =====================================
   DRAG AND DROP
===================================== */

["dragenter", "dragover"].forEach(eventName => {
    uploadBox.addEventListener(eventName, event => {
        event.preventDefault();
        uploadBox.classList.add("drag-over");
    });
});

["dragleave", "drop"].forEach(eventName => {
    uploadBox.addEventListener(eventName, event => {
        event.preventDefault();
        uploadBox.classList.remove("drag-over");
    });
});

uploadBox.addEventListener("drop", event => {
    const files = Array.from(event.dataTransfer.files || []);

    if (files.length) {
        selectedFiles = files;
        updateFileInfo();
    }
});

/* =====================================
   SPLIT SLIDER
===================================== */

splitSlider.addEventListener("input", async () => {
    splitPosition = Number(splitSlider.value);
    splitValue.textContent = `${splitPosition}%`;

    await rebuildExistingSplits();
});

/* =====================================
   IMAGE PROCESSING
===================================== */

async function addImageFile(file) {
    const dataUrl = await readAsDataURL(file);
    const img = await loadImage(dataUrl);

    await appendDecodedImage(img, {
        name: file.name,
        originalBlob: file,
        originalDataUrl: dataUrl
    });
}

/* =====================================
   DUAL PAGE DETECTION
===================================== */

function shouldSplitImage(width, height) {
    const detectionMode =
        document.getElementById("dualDetection").value;

    const direction =
        document.getElementById("readingDirection").value;

    // Detection OFF: never split.
    if (detectionMode !== "auto") {
        return false;
    }

    const ratio = width / height;

    /*
       MANGA:
       Keep the original detection rule.
       Only split images with ratio >= 1.35.

       COMIC:
       Split landscape images.
       Even images with ratio 1.20 or 1.30
       will be split.
    */

    if (direction === "ltr") {
        return width > height;
    }

    return ratio >= 1.35;
}

async function appendDecodedImage(img, meta) {
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;

    const isSpread = shouldSplitImage(width, height);

    if (isSpread) {

        // Keep the existing blank-page imposition rule.
        if (processedPages.length % 2 === 1) {
            const blank = await createBlankPage(
                Math.floor(width / 2),
                height
            );

            blank.autoInserted = true;
            processedPages.push(blank);
        }

        await appendSpread(img, meta, splitPosition);

        splitControl.hidden = false;

    } else {

        let blob = meta.originalBlob;
        let dataUrl = meta.originalDataUrl;

        // Preserve original file bytes whenever possible.
        if (!blob) {
            const canvas = document.createElement("canvas");

            canvas.width = width;
            canvas.height = height;

            canvas.getContext("2d").drawImage(img, 0, 0);

            blob = await canvasToBlob(canvas, "image/png");
            dataUrl = await readAsDataURL(blob);
        }

        processedPages.push({
            type: "image",
            sourceType: "single",
            name: meta.name || "Page",
            blob,
            dataUrl,
            width,
            height,
            sourceImage: img,
            sourceWidth: width,
            sourceHeight: height
        });
    }
}

/* =====================================
   SPLIT SPREAD
===================================== */

async function appendSpread(img, meta, position) {
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;

    const leftWidth = Math.max(
        1,
        Math.floor(width * position / 100)
    );

    const rightWidth = Math.max(
        1,
        width - leftWidth
    );

    const rightCanvas = cropPage(
        img,
        leftWidth,
        0,
        rightWidth,
        height
    );

    const leftCanvas = cropPage(
        img,
        0,
        0,
        leftWidth,
        height
    );

    const direction =
        document.getElementById("readingDirection").value;

    const right = await makePageFromCanvas(rightCanvas, {
        sourceType: "spread",
        side: "right",
        name: `${meta.name} - Right`,
        sourceImage: img,
        sourceDataUrl: meta.originalDataUrl || null,
        sourceWidth: width,
        sourceHeight: height
    });

    const left = await makePageFromCanvas(leftCanvas, {
        sourceType: "spread",
        side: "left",
        name: `${meta.name} - Left`,
        sourceImage: img,
        sourceDataUrl: meta.originalDataUrl || null,
        sourceWidth: width,
        sourceHeight: height
    });

    /*
       MANGA RTL:
       Right page first, then Left page.

       COMIC LTR:
       Left page first, then Right page.
    */

    if (direction === "rtl") {
        processedPages.push(right, left);
    } else {
        processedPages.push(left, right);
    }
}

/* =====================================
   PDF PROCESSING
===================================== */

async function processPdf(file) {
    if (!window.pdfjsLib) {
        throw new Error(
            "PDF.js did not load. Check your internet connection."
        );
    }

    pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

    const bytes = new Uint8Array(await file.arrayBuffer());

    const pdf = await pdfjsLib.getDocument({
        data: bytes
    }).promise;

    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
        const pdfPage = await pdf.getPage(pageNo);

        const viewport = pdfPage.getViewport({
            scale: 2
        });

        const canvas = document.createElement("canvas");

        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);

        await pdfPage.render({
            canvasContext: canvas.getContext("2d"),
            viewport
        }).promise;

        const blob = await canvasToBlob(
            canvas,
            "image/png"
        );

        const dataUrl = await readAsDataURL(blob);
        const img = await loadImage(dataUrl);

        await appendDecodedImage(img, {
            name: `${file.name} - ${String(pageNo).padStart(3, "0")}`,
            originalBlob: blob,
            originalDataUrl: dataUrl
        });
    }
}

/* =====================================
   ZIP / CBZ PROCESSING
===================================== */

async function processArchive(file) {
    if (typeof JSZip === "undefined") {
        throw new Error(
            "JSZip did not load. Check your internet connection."
        );
    }

    const zip = await JSZip.loadAsync(file);

    const entries = Object.values(zip.files)
        .filter(entry =>
            !entry.dir && IMAGE_EXTENSIONS.test(entry.name)
        )
        .sort((a, b) => naturalSort(a.name, b.name));

    for (const entry of entries) {
        const blob = await entry.async("blob");
        const dataUrl = await readAsDataURL(blob);
        const img = await loadImage(dataUrl);

        await appendDecodedImage(img, {
            name: entry.name.split("/").pop(),
            originalBlob: blob,
            originalDataUrl: dataUrl
        });
    }
}

/* =====================================
   PROCESS BUTTON
===================================== */

processBtn.addEventListener("click", async () => {
    if (!selectedFiles.length) {
        alert("Please select files first.");
        return;
    }

    processBtn.disabled = true;
    processBtn.textContent = "Processing...";

    exportBtn.disabled = true;

    processedPages = [];
    blankCounter = 0;

    splitControl.hidden = true;

    try {
        for (const file of selectedFiles) {

            if (isImageFile(file)) {
                await addImageFile(file);

            } else if (
                PDF_EXT.test(file.name) ||
                file.type === "application/pdf"
            ) {
                await processPdf(file);

            } else if (
                ARCHIVE_EXT.test(file.name) ||
                (file.type && file.type.includes("zip"))
            ) {
                await processArchive(file);

            } else {
                console.warn(
                    "Skipped unsupported file:",
                    file.name
                );
            }
        }

        renderPreview();

        if (!processedPages.length) {
            alert(
                "No supported pages found. Check the file types and browser image support."
            );
        }

    } catch (error) {
        console.error(error);

        alert(`Processing failed: ${error.message}`);

    } finally {
        processBtn.disabled = false;
        processBtn.textContent = "Process Files";
    }
});

/* =====================================
   REBUILD EXISTING SPLITS
===================================== */

async function rebuildExistingSplits() {
    const spreadGroups = [];

    for (let i = 0; i < processedPages.length; i++) {
        const page = processedPages[i];

        if (
            page.sourceType === "spread" &&
            page.sourceImage
        ) {
            let group = spreadGroups.find(
                g => g.image === page.sourceImage
            );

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
        const width = group.image.naturalWidth;
        const height = group.image.naturalHeight;

        const leftWidth = Math.max(
            1,
            Math.floor(width * splitPosition / 100)
        );

        const rightWidth = Math.max(
            1,
            width - leftWidth
        );

        const rightCanvas = cropPage(
            group.image,
            leftWidth,
            0,
            rightWidth,
            height
        );

        const leftCanvas = cropPage(
            group.image,
            0,
            0,
            leftWidth,
            height
        );

        for (const index of group.indexes) {
            const page = processedPages[index];

            const canvas = page.side === "right"
                ? rightCanvas
                : leftCanvas;

            const blob = await canvasToBlob(
                canvas,
                "image/png"
            );

            page.blob = blob;
            page.dataUrl = await readAsDataURL(blob);
            page.width = canvas.width;
            page.height = canvas.height;
        }
    }

    renderPreview();
}

/* =====================================
   RENDER PREVIEW
===================================== */
function renderPreview() {
    const direction =
        document.getElementById("readingDirection").value;

    pageGrid.style.direction =
        direction === "ltr" ? "ltr" : "rtl";

    pageGrid.innerHTML = "";

    if (!processedPages.length) {
        pageGrid.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">▤</div>
                <p>Your pages will appear here.</p>
            </div>
        `;
    }

    processedPages.forEach((page, index) => {
        const card = document.createElement("div");

        card.className = "page-card";

        const info = document.createElement("div");
        info.className = "page-info";

        const title = document.createElement("strong");

        title.textContent =
            `Page ${String(index + 1).padStart(3, "0")}`;

        info.appendChild(title);

        if (
            page.type === "blank" ||
            page.sourceType === "spread"
        ) {
            const badge = document.createElement("span");

            badge.className = "page-badge";

            badge.textContent =
                page.type === "blank"
                    ? (page.autoInserted ? "AUTO BLANK" : "BLANK")
                    : `SPLIT ${page.side.toUpperCase()}`;

            info.appendChild(badge);
        }

        const wrapper = document.createElement("div");
        wrapper.className = "page-img-wrapper";

        const image = document.createElement("img");

        image.src = page.dataUrl;
        image.alt = `Page ${index + 1}`;
        image.className = "page-image";

        wrapper.appendChild(image);

        const actions = document.createElement("div");
        actions.className = "card-actions";

        const insertButton = document.createElement("button");

        insertButton.type = "button";
        insertButton.textContent = "+ Blank";

        insertButton.addEventListener("click", () => {
            insertBlankAt(index);
        });

        const deleteButton = document.createElement("button");

        deleteButton.type = "button";
        deleteButton.className = "del-btn";
        deleteButton.textContent = "Delete";

        deleteButton.addEventListener("click", () => {
            deletePage(index);
        });

        actions.append(insertButton, deleteButton);

        card.append(info, wrapper, actions);

        pageGrid.appendChild(card);
    });

    totalCount.textContent =
        `${processedPages.length} PAGES`;

    blankCounter = processedPages.filter(
        page => page.type === "blank"
    ).length;

    blankCount.textContent =
        `Blank pages: ${blankCounter}`;

    exportBtn.disabled =
        processedPages.length === 0;

    splitControl.hidden =
        !processedPages.some(
            page => page.sourceType === "spread"
        );
}

/* =====================================
   INSERT BLANK PAGE
===================================== */

async function insertBlankAt(index) {
    const refPage = processedPages[index] || {
        width: 1200,
        height: 1750
    };

    const blank = await createBlankPage(
        refPage.width,
        refPage.height
    );

    processedPages.splice(index, 0, blank);

    renderPreview();
}

/* =====================================
   DELETE PAGE
===================================== */

function deletePage(index) {
    processedPages.splice(index, 1);

    renderPreview();
}

/* =====================================
   ZIP / CBZ EXPORT
===================================== */

async function exportZipOrCbz(format) {
    if (typeof JSZip === "undefined") {
        throw new Error("JSZip library is unavailable.");
    }

    const zip = new JSZip();

    const folder = zip.folder("manga_print_pages");

    for (let i = 0; i < processedPages.length; i++) {
        const page = processedPages[i];

        const blob = page.blob ||
            await (await fetch(page.dataUrl)).blob();

        const extensionByMime = {
            "image/jpeg": "jpg",
            "image/png": "png",
            "image/webp": "webp",
            "image/avif": "avif",
            "image/bmp": "bmp",
            "image/tiff": "tiff"
        };

        const extension =
            extensionByMime[blob.type] || "png";

        folder.file(
            `${String(i + 1).padStart(4, "0")}.${extension}`,
            blob
        );
    }

    const content = await zip.generateAsync({
        type: "blob"
    });

    downloadBlob(
        content,
        `manga_print_pages.${format}`
    );
}

/* =====================================
   PDF EXPORT
===================================== */

async function exportPdf() {
    if (!window.jspdf || !window.jspdf.jsPDF) {
        throw new Error(
            "PDF export library did not load. Check your internet connection."
        );
    }

    const { jsPDF } = window.jspdf;

    let doc = null;

    for (let i = 0; i < processedPages.length; i++) {
        const page = processedPages[i];

        const img = await loadImage(page.dataUrl);

        const orientation =
            img.naturalWidth >= img.naturalHeight
                ? "landscape"
                : "portrait";

        const widthPt =
            img.naturalWidth * 72 / 300;

        const heightPt =
            img.naturalHeight * 72 / 300;

        if (!doc) {
            doc = new jsPDF({
                orientation,
                unit: "pt",
                format: [widthPt, heightPt],
                compress: true
            });

        } else {
            doc.addPage(
                [widthPt, heightPt],
                orientation
            );
        }

        doc.addImage(
            page.dataUrl,
            "PNG",
            0,
            0,
            widthPt,
            heightPt,
            undefined,
            "FAST"
        );
    }

    doc.save("manga_print_pages.pdf");
}

/* =====================================
   DOWNLOAD HELPER
===================================== */

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);

    link.click();
    link.remove();

    setTimeout(() => {
        URL.revokeObjectURL(url);
    }, 1500);
}

/* =====================================
   EXPORT BUTTON
===================================== */

exportBtn.addEventListener("click", async () => {
    if (!processedPages.length) return;

    exportBtn.disabled = true;

    const originalText = exportBtn.textContent;

    exportBtn.textContent = "Preparing export...";

    try {
        const format =
            document.getElementById("exportFormat").value;

        if (format === "pdf") {
            await exportPdf();
        } else {
            await exportZipOrCbz(format);
        }

    } catch (error) {
        console.error(error);

        alert(`Export failed: ${error.message}`);

    } finally {
        exportBtn.disabled =
            processedPages.length === 0;

        exportBtn.textContent = originalText;
    }
});

/* =====================================
   INITIALIZE
===================================== */

splitValue.textContent = `${splitPosition}%`;

renderPreview();
