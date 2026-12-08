
/* =====================================
   APEX CANAL - PDF TOOLS SYSTEM
   Split / Merge / Rename / ZIP
   Verified Page Count Edition
===================================== */

(() => {
    "use strict";

    const PDF_LIB_URL =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js";

    const JSZIP_URL =
        "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";

    let pdfFiles = [];
    let currentMode = "merge";

    function loadLibrary(url, globalName) {
        return new Promise((resolve, reject) => {
            if (window[globalName]) {
                resolve(window[globalName]);
                return;
            }

            const existing = document.querySelector(
                `script[data-pdf-library="${globalName}"]`
            );

            if (existing) {
                if (existing.dataset.loaded === "true") {
                    resolve(window[globalName]);
                    return;
                }

                existing.addEventListener("load", () =>
                    resolve(window[globalName]), { once: true });

                existing.addEventListener("error", () =>
                    reject(new Error(globalName + " failed to load")),
                    { once: true }
                );
                return;
            }

            const script = document.createElement("script");
            script.src = url;
            script.dataset.pdfLibrary = globalName;

            script.onload = () => {
                if (window[globalName]) {
                    script.dataset.loaded = "true";
                    resolve(window[globalName]);
                } else {
                    reject(new Error(globalName + " failed to load"));
                }
            };

            script.onerror = () =>
                reject(new Error("Library download failed: " + globalName));

            document.head.appendChild(script);
        });
    }

    const escapeHTML = value =>
        String(value).replace(/[&<>"']/g, char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        })[char]);

    function downloadBlob(blob, filename) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");

        link.href = url;
        link.download = filename;

        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => URL.revokeObjectURL(url), 5000);
    }

    function createInterface() {
        if (document.getElementById("apex-pdf-tools")) return;

        const main = document.querySelector("main.container");

        if (!main) {
            console.error("PDF Tools: main.container not found.");
            return;
        }

        const nav = document.createElement("div");
        nav.className = "pdf-tools-nav";

        nav.innerHTML = `
            <button type="button" id="openPdfTools">
                <span>📄</span> PDF Tools
            </button>
        `;

        const panel = document.createElement("section");
        panel.id = "apex-pdf-tools";
        panel.className = "pdf-tools-panel";
        panel.hidden = true;

        panel.innerHTML = `
            <div class="pdf-tools-heading">
                <div>
                    <span class="pdf-eyebrow">APEX CANAL</span>
                    <h2>PDF Management</h2>
                    <p>Manage, split and combine your PDF files.</p>
                </div>
                <button type="button" id="closePdfTools"
                    class="pdf-close-btn">✕</button>
            </div>

            <div class="pdf-mode-tabs">
                <button class="pdf-mode active" data-mode="merge">
                    📚 Merger
                </button>
                <button class="pdf-mode" data-mode="split">
                    ✂️ Splitter
                </button>
            </div>

            <div class="pdf-upload-area" id="pdfDropArea">
                <div class="pdf-upload-icon">📁</div>
                <h3>Select PDF Files</h3>
                <p>Choose one or multiple PDF files</p>
                <label class="pdf-select-btn" for="pdfInput">
                    Browse Files
                </label>
                <input id="pdfInput" type="file"
                    accept=".pdf,application/pdf" multiple hidden>
            </div>

            <div class="pdf-file-section">
                <div class="pdf-file-heading">
                    <strong>Selected Files</strong>
                    <span id="pdfFileCount">0 files</span>
                </div>
                <div id="pdfFileList" class="pdf-file-list">
                    <p class="pdf-empty">No PDF files selected.</p>
                </div>
            </div>

            <div id="mergeOptions" class="pdf-options">
                <label for="mergeName">Output PDF Name</label>
                <input id="mergeName" type="text"
                    value="Merged_Document">

                <p class="pdf-hint">
                    Files will be merged in the order shown above.
                </p>

                <button type="button" id="mergePdfBtn"
                    class="pdf-action-btn">
                    📚 Merge PDF Files
                </button>
            </div>

            <div id="splitOptions" class="pdf-options" hidden>
                <div id="pdfPageInfo" class="pdf-page-info">
                    Upload one PDF to see its total pages.
                </div>

                <label for="splitMethod">Split Method</label>

                <select id="splitMethod">
                    <option value="range">Page Range</option>
                    <option value="every">Every N Pages</option>
                    <option value="all">Every Page Separately</option>
                </select>

                <div id="rangeSetting">
                    <label for="pageRanges">Page Ranges</label>
                    <input id="pageRanges" type="text"
                        placeholder="Example: 1-10, 11-20">

                    <p class="pdf-hint">
                        Example: 1-10, 11-20, 21-30
                    </p>
                </div>

                <div id="everySetting" hidden>
                    <label for="pagesPerFile">Pages Per PDF</label>
                    <input id="pagesPerFile" type="number"
                        min="1" value="10">
                    <p class="pdf-hint">
                        Example: 10 pages per PDF.
                    </p>
                </div>

                <label for="splitName">Output File Prefix</label>
                <input id="splitName" type="text" value="Split_PDF">

                <div id="splitPreview" class="pdf-page-info">
                    Split preview will appear here.
                </div>

                <button type="button" id="splitPdfBtn"
                    class="pdf-action-btn">
                    ✂️ Split PDF
                </button>
            </div>

            <div id="pdfStatus" class="pdf-status"
                aria-live="polite"></div>
        `;

        main.appendChild(nav);
        main.appendChild(panel);

        const $ = id => document.getElementById(id);

        $("openPdfTools").addEventListener("click", () => {
            panel.hidden = false;
            panel.scrollIntoView({ behavior: "smooth" });
        });

        $("closePdfTools").addEventListener("click", () => {
            panel.hidden = true;
        });

        panel.querySelectorAll(".pdf-mode").forEach(button => {
            button.addEventListener("click", () => {
                currentMode = button.dataset.mode;

                panel.querySelectorAll(".pdf-mode").forEach(btn =>
                    btn.classList.toggle("active", btn === button)
                );

                $("mergeOptions").hidden = currentMode !== "merge";
                $("splitOptions").hidden = currentMode !== "split";
            });
        });

        $("pdfInput").addEventListener("change", event => {
            addFiles(event.target.files);
        });

        $("splitMethod").addEventListener("change", () => {
            updateSplitMethod();
            updateSplitPreview();
        });

        $("pagesPerFile").addEventListener("input", updateSplitPreview);
        $("pageRanges").addEventListener("input", updateSplitPreview);

        $("mergePdfBtn").addEventListener("click", mergePDFs);
        $("splitPdfBtn").addEventListener("click", splitPDF);

        setupDragDrop();
    }

    function updateSplitMethod() {
        const method = document.getElementById("splitMethod").value;

        document.getElementById("rangeSetting").hidden =
            method !== "range";

        document.getElementById("everySetting").hidden =
            method !== "every";
    }

    function addFiles(files) {
        Array.from(files).forEach(file => {
            if (
                file.type === "application/pdf" ||
                file.name.toLowerCase().endsWith(".pdf")
            ) {
                pdfFiles.push(file);
            }
        });

        renderFiles();
        document.getElementById("pdfInput").value = "";

        updatePageInfo();
    }

    function renderFiles() {
        const list = document.getElementById("pdfFileList");
        const count = document.getElementById("pdfFileCount");

        count.textContent = `${pdfFiles.length} files`;

        if (!pdfFiles.length) {
            list.innerHTML =
                '<p class="pdf-empty">No PDF files selected.</p>';
            return;
        }

        list.innerHTML = pdfFiles.map((file, index) => `
            <div class="pdf-file-item">
                <span class="pdf-file-number">${index + 1}</span>
                <span class="pdf-file-icon">📕</span>

                <div class="pdf-file-details">
                    <strong>${escapeHTML(file.name)}</strong>
                    <small>${(file.size / 1024 / 1024).toFixed(2)} MB</small>
                </div>

                <button type="button" data-up="${index}"
                    ${index === 0 ? "disabled" : ""}>↑</button>

                <button type="button" data-down="${index}"
                    ${index === pdfFiles.length - 1 ? "disabled" : ""}>↓</button>

                <button type="button" data-remove="${index}"
                    class="pdf-remove-btn">✕</button>
            </div>
        `).join("");

        list.querySelectorAll("[data-up]").forEach(button => {
            button.addEventListener("click", () => {
                const i = Number(button.dataset.up);

                [pdfFiles[i - 1], pdfFiles[i]] =
                    [pdfFiles[i], pdfFiles[i - 1]];

                renderFiles();
                updatePageInfo();
            });
        });

        list.querySelectorAll("[data-down]").forEach(button => {
            button.addEventListener("click", () => {
                const i = Number(button.dataset.down);

                [pdfFiles[i + 1], pdfFiles[i]] =
                    [pdfFiles[i], pdfFiles[i + 1]];

                renderFiles();
                updatePageInfo();
            });
        });

        list.querySelectorAll("[data-remove]").forEach(button => {
            button.addEventListener("click", () => {
                pdfFiles.splice(Number(button.dataset.remove), 1);
                renderFiles();
                updatePageInfo();
            });
        });
    }

    function setupDragDrop() {
        const area = document.getElementById("pdfDropArea");

        area.addEventListener("dragover", event => {
            event.preventDefault();
            area.classList.add("drag-active");
        });

        area.addEventListener("dragleave", () => {
            area.classList.remove("drag-active");
        });

        area.addEventListener("drop", event => {
            event.preventDefault();
            area.classList.remove("drag-active");
            addFiles(event.dataTransfer.files);
        });
    }

    function setStatus(message, type = "info") {
        const status = document.getElementById("pdfStatus");

        status.className = "pdf-status " + type;
        status.textContent = message;
    }

    function safeFilename(name) {
        return (name || "PDF_Document")
            .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
            .trim()
            .replace(/\.pdf$/i, "") || "PDF_Document";
    }

    async function getPDFDocument(file) {
        const { PDFDocument } = await loadLibrary(
            PDF_LIB_URL, "PDFLib"
        );

        const bytes = await file.arrayBuffer();

        return await PDFDocument.load(bytes, {
            ignoreEncryption: false
        });
    }

    async function updatePageInfo() {
        const info = document.getElementById("pdfPageInfo");

        if (!info) return;

        if (pdfFiles.length !== 1) {
            info.textContent =
                "Select exactly one PDF to see its total pages.";
            updateSplitPreview();
            return;
        }

        info.textContent = "Reading PDF page count...";

        try {
            const source = await getPDFDocument(pdfFiles[0]);

            info.textContent =
                `📄 Total Pages: ${source.getPageCount()}`;

            updateSplitPreview();

        } catch (error) {
            info.textContent = "Unable to read PDF: " + error.message;
        }
    }

    function parseRanges(text, totalPages) {
        if (!text.trim()) {
            throw new Error("Please enter page ranges.");
        }

        const parts = text.split(",");
        const ranges = [];

        for (const raw of parts) {
            const part = raw.trim();
            const match = part.match(/^(\d+)\s*(?:-\s*(\d+))?$/);

            if (!match) {
                throw new Error("Invalid range: " + part);
            }

            const start = Number(match[1]);
            const end = Number(match[2] || match[1]);

            if (
                start < 1 ||
                end < start ||
                end > totalPages
            ) {
                throw new Error(
                    `Invalid page range: ${part}. Total pages: ${totalPages}`
                );
            }

            ranges.push([start - 1, end - 1]);
        }

        return ranges;
    }

    function makeRanges(method, totalPages) {
        const ranges = [];

        if (method === "range") {
            return parseRanges(
                document.getElementById("pageRanges").value,
                totalPages
            );
        }

        if (method === "every") {
            const size = Number(
                document.getElementById("pagesPerFile").value
            );

            if (!Number.isSafeInteger(size) || size < 1) {
                throw new Error("Enter a valid pages-per-file number.");
            }

            for (let start = 0; start < totalPages; start += size) {
                const end = Math.min(start + size - 1, totalPages - 1);
                ranges.push([start, end]);
            }

            return ranges;
        }

        if (method === "all") {
            for (let page = 0; page < totalPages; page++) {
                ranges.push([page, page]);
            }

            return ranges;
        }

        throw new Error("Unknown split method.");
    }

    function updateSplitPreview() {
        const preview = document.getElementById("splitPreview");

        if (!preview) return;

        if (pdfFiles.length !== 1) {
            preview.textContent = "Select one PDF to preview the split.";
            return;
        }

        const method = document.getElementById("splitMethod").value;
        const info = document.getElementById("pdfPageInfo");

        const match = info.textContent.match(/Total Pages:\s*(\d+)/);

        if (!match) {
            preview.textContent = "Waiting for PDF page count...";
            return;
        }

        const total = Number(match[1]);

        try {
            const ranges = makeRanges(method, total);

            const totalOutputPages = ranges.reduce(
                (sum, range) => sum + range[1] - range[0] + 1,
                0
            );

            preview.textContent =
                `📦 Output PDFs: ${ranges.length} | ` +
                `Pages included: ${totalOutputPages} / ${total}`;

        } catch (error) {
            preview.textContent = error.message;
        }
    }

    async function mergePDFs() {
        if (pdfFiles.length < 2) {
            setStatus("Please select at least 2 PDF files.", "error");
            return;
        }

        const button = document.getElementById("mergePdfBtn");
        button.disabled = true;

        try {
            setStatus("Loading PDF engine...");

            const { PDFDocument } = await loadLibrary(
                PDF_LIB_URL, "PDFLib"
            );

            const merged = await PDFDocument.create();

            for (let i = 0; i < pdfFiles.length; i++) {
                setStatus(
                    `Merging file ${i + 1} of ${pdfFiles.length}...`
                );

                const source = await getPDFDocument(pdfFiles[i]);

                const copied = await merged.copyPages(
                    source,
                    source.getPageIndices()
                );

                copied.forEach(page => merged.addPage(page));
            }

            const result = await merged.save();

            const name = safeFilename(
                document.getElementById("mergeName").value
            );

            downloadBlob(
                new Blob([result], { type: "application/pdf" }),
                name + ".pdf"
            );

            setStatus("PDF files merged successfully!", "success");

        } catch (error) {
            console.error(error);
            setStatus("Merge failed: " + error.message, "error");

        } finally {
            button.disabled = false;
        }
    }

    async function splitPDF() {
        if (pdfFiles.length !== 1) {
            setStatus(
                "Please select exactly one PDF file for splitting.",
                "error"
            );
            return;
        }

        const button = document.getElementById("splitPdfBtn");
        button.disabled = true;

        try {
            setStatus("Loading PDF tools...");

            const { PDFDocument } = await loadLibrary(
                PDF_LIB_URL, "PDFLib"
            );

            const JSZip = await loadLibrary(
                JSZIP_URL, "JSZip"
            );

            setStatus("Reading original PDF...");

            const source = await getPDFDocument(pdfFiles[0]);
            const totalPages = source.getPageCount();

            if (!totalPages || totalPages < 1) {
                throw new Error("This PDF contains no readable pages.");
            }

            const method =
                document.getElementById("splitMethod").value;

            const ranges = makeRanges(method, totalPages);

            if (!ranges.length) {
                throw new Error("No output PDF ranges were created.");
            }

            const expectedPages = ranges.reduce(
                (sum, range) => sum + range[1] - range[0] + 1,
                0
            );

            if (expectedPages !== totalPages && method !== "range") {
                throw new Error(
                    "Page verification failed. No files were downloaded."
                );
            }

            const zip = new JSZip();

            let verifiedPages = 0;

            for (let i = 0; i < ranges.length; i++) {
                const [start, end] = ranges[i];
                const expectedCount = end - start + 1;

                setStatus(
                    `Creating PDF ${i + 1}/${ranges.length} ` +
                    `(Pages ${start + 1}-${end + 1})...`
                );

                const output = await PDFDocument.create();

                const pageIndices = [];

                for (let page = start; page <= end; page++) {
                    pageIndices.push(page);
                }

                const copied = await output.copyPages(
                    source,
                    pageIndices
                );

                if (copied.length !== expectedCount) {
                    throw new Error(
                        `Page copy failed in output ${i + 1}.`
                    );
                }

                copied.forEach(page => output.addPage(page));

                if (output.getPageCount() !== expectedCount) {
                    throw new Error(
                        `Page count mismatch in output ${i + 1}.`
                    );
                }

                const outputBytes = await output.save();

                // Re-open the generated PDF to verify its pages.
                const check = await PDFDocument.load(outputBytes);

                if (check.getPageCount() !== expectedCount) {
                    throw new Error(
                        `Verification failed for output ${i + 1}.`
                    );
                }

                verifiedPages += check.getPageCount();

                const prefix = safeFilename(
                    document.getElementById("splitName").value
                );

                const filename =
                    `${prefix}_${String(i + 1).padStart(3, "0")}` +
                    `_Pages_${start + 1}-${end + 1}.pdf`;

                zip.file(filename, outputBytes);
            }

            if (verifiedPages !== expectedPages) {
                throw new Error(
                    `Final verification failed: ${verifiedPages} / ` +
                    `${expectedPages} pages.`
                );
            }

            if (method !== "range" && verifiedPages !== totalPages) {
                throw new Error(
                    "Not all original pages were included."
                );
            }

            setStatus(
                `Verified ${ranges.length} PDF files. Preparing ZIP...`
            );

            const zipBlob = await zip.generateAsync({
                type: "blob",
                compression: "DEFLATE",
                compressionOptions: { level: 5
                }
            });

            const prefix = safeFilename(
                document.getElementById("splitName").value
            );

            downloadBlob(zipBlob, prefix + ".zip");

            setStatus(
                `Success! ${ranges.length} PDFs created. ` +
                `${verifiedPages} pages verified.`,
                "success"
            );

        } catch (error) {
            console.error("PDF Split Error:", error);

            setStatus(
                "Split failed: " + error.message,
                "error"
            );

        } finally {
            button.disabled = false;
        }
    }

    function start() {
        createInterface();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start);
    } else {
        start();
    }

})();
