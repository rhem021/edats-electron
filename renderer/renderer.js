// renderer/renderer.js
let selectedFile = null;
let fileData = null;

document.addEventListener('DOMContentLoaded', () => {
    const selectFileBtn = document.getElementById('selectFileBtn');
    const fetchUrlBtn = document.getElementById('fetchUrlBtn');
    const pdfUrlInput = document.getElementById('pdfUrlInput');
    const urlFileInfo = document.getElementById('urlFileInfo');
    const fileInfo = document.getElementById('fileInfo');
    const processBtn = document.getElementById('processBtn');
    const statusDiv = document.getElementById('status');
    const pdfPreviewSection = document.getElementById('pdfPreviewSection');
    const pdfPreview = document.getElementById('pdfPreview');
    const topLeftBtn = document.getElementById('topLeftBtn');
    const topRightBtn = document.getElementById('topRightBtn');
    const selectedPositionInput = document.getElementById('selectedPosition');
    const signatureOfficerSelect = document.getElementById('signatureOfficer');
    const signatureInfoDiv = document.getElementById('signatureInfo');

    // Position button handlers
    function setActivePositionButton(activeBtn) {
        topLeftBtn.classList.remove('active');
        topRightBtn.classList.remove('active');
        activeBtn.classList.add('active');
        selectedPositionInput.value = activeBtn.dataset.position;
    }

    setActivePositionButton(topLeftBtn);

    topLeftBtn.addEventListener('click', () => {
        setActivePositionButton(topLeftBtn);
    });

    topRightBtn.addEventListener('click', () => {
        setActivePositionButton(topRightBtn);
    });

    // Load signature officers
    async function loadSignatureOfficers() {
        try {
            showStatus('Loading signature officers...', 'loading');

            const response = await fetch('https://script.google.com/macros/s/AKfycbwym9GBMOnBJmfQg2ClboHeH5LTj3MgqQA6fFObvKjm7QNLnvoafIB-WI9gS14vWGcQ-w/exec?action=getHelpers');
            const result = await response.json();

            if (result.status === 'success' && result.helpers.length > 0) {
                signatureOfficerSelect.innerHTML = '';
                result.helpers.forEach((helper, index) => {
                    const option = document.createElement('option');
                    option.value = helper.name;
                    option.textContent = helper.name;
                    option.dataset.signatureLink = helper.signatureLink;
                    signatureOfficerSelect.appendChild(option);
                    // Select the first officer by default
                    if (index === 0) {
                        signatureOfficerSelect.value = helper.name;
                        // Trigger change event to update signature info
                        signatureOfficerSelect.dispatchEvent(new Event('change'));
                    }
                });

                signatureOfficerSelect.disabled = false;
                showStatus('Signature officers loaded. Default officer selected.', 'success');
            } else {
                throw new Error('No helpers found or error loading data');
            }
        } catch (error) {
            console.error('Error loading signature officers:', error);
            signatureOfficerSelect.innerHTML = '<option value="">Failed to load officers</option>';
            showStatus('Error loading signature officers: ' + error.message, 'error');
        }
    }

    // Load signature officers when the app starts
    loadSignatureOfficers();

    // Handle signature officer selection
    signatureOfficerSelect.addEventListener('change', function() {
        const selectedOption = this.options[this.selectedIndex];
        if (selectedOption.value) {
            const signatureLink = selectedOption.dataset.signatureLink;
            signatureInfoDiv.innerHTML = `
                <strong>Selected Officer:</strong> ${selectedOption.value}<br>
                <strong>Signature:</strong> <a href="${signatureLink}" target="_blank">View Signature</a>
            `;
        } else {
            signatureInfoDiv.innerHTML = '';
        }
    });

    // Select file button
    selectFileBtn.addEventListener('click', async () => {
        try {
            const result = await window.electronAPI.selectFile();
            if (result.canceled) return;

            selectedFile = result.filePaths[0];
            fileData = result.fileData;

            fileInfo.innerHTML = `
                <strong>Selected File:</strong> ${result.fileName}<br>
                <strong>Size:</strong> ${(result.fileSize / 1024).toFixed(2)} KB<br>
                <strong>Type:</strong> ${result.fileType}
            `;

            pdfPreview.src = result.tempPreviewPath;
            pdfPreviewSection.style.display = 'block';

            pdfUrlInput.value = '';
            urlFileInfo.innerHTML = '';

            processBtn.disabled = false;

        } catch (error) {
            showStatus('Error selecting file: ' + error.message, 'error');
        }
    });

    // Fetch URL button
    fetchUrlBtn.addEventListener('click', async () => {
        const url = pdfUrlInput.value.trim();
        if (!url) {
            showStatus('Please enter a PDF URL.', 'error');
            return;
        }

        try {
            new URL(url);
        } catch (e) {
            showStatus('Please enter a valid URL.', 'error');
            return;
        }

        showStatus('Fetching PDF from URL...', 'loading');

        try {
            const result = await window.electronAPI.fetchPdfFromUrl(url);

            if (result.error) {
                throw new Error(result.error);
            }

            selectedFile = result.fileName;
            fileData = result.fileData;

            urlFileInfo.innerHTML = `
                <strong>Fetched File:</strong> ${result.fileName}<br>
                <strong>Size:</strong> ${(result.fileSize / 1024).toFixed(2)} KB<br>
                <strong>From URL:</strong> ${url.substring(0, 50)}${url.length > 50 ? '...' : ''}
            `;

            pdfPreview.src = result.tempPreviewPath;
            pdfPreviewSection.style.display = 'block';

            fileInfo.innerHTML = '';

            processBtn.disabled = false;
            showStatus('PDF fetched successfully. Preview loaded.', 'success');

        } catch (error) {
            console.error("Error fetching PDF:", error);
            showStatus('Error fetching PDF: ' + error.message, 'error');
            pdfPreviewSection.style.display = 'none';
        }
    });

    // Process document button
    processBtn.addEventListener('click', async () => {
        if (!fileData) {
            showStatus('Please select a file or fetch a PDF from a URL first!', 'error');
            return;
        }

        // Get signature officer
        const selectedOfficer = signatureOfficerSelect.value;
        const selectedOption = signatureOfficerSelect.options[signatureOfficerSelect.selectedIndex];
        const signatureLink = selectedOption ? selectedOption.dataset.signatureLink : '';

        if (!selectedOfficer) {
            showStatus('Please select a signature officer!', 'error');
            return;
        }

        const selectedPosition = selectedPositionInput.value;

        showStatus('Processing document...', 'loading');

        console.log("Sending data to main process:", {
            pdfBase64: fileData.substring(0, 100) + "...", // Log first 100 chars of base64
            originalName: selectedFile ? selectedFile.split('\\').pop().split('/').pop() : 'fetched_document.pdf',
            timestamp: new Date().toISOString(),
            signatureOfficer: selectedOfficer,
            signatureLink: signatureLink,
            documentId: generateDocumentId(),
            overlayPosition: selectedPosition
        });

        try {
            const data = {
                pdfBase64: fileData,
                originalName: selectedFile ? selectedFile.split('\\').pop().split('/').pop() : 'fetched_document.pdf',
                timestamp: new Date().toISOString(),
                signatureOfficer: selectedOfficer,
                signatureLink: signatureLink,
                documentId: generateDocumentId(),
                overlayPosition: selectedPosition
            };

            const result = await window.electronAPI.processDocument(data);

            if (result.status === 'success') {
                showStatus(`
                    Document processed successfully!<br>
                    File saved to: ${result.localFilePath}<br>
                    File name: ${result.modifiedFileName}
                `, 'success');
            } else {
                showStatus(`Error: ${result.message}`, 'error');
            }

        } catch (error) {
            showStatus('Error processing document: ' + error.message, 'error');
        }
    });

    function showStatus(message, type) {
        statusDiv.innerHTML = message;
        statusDiv.className = `status-${type}`;
    }

    function generateDocumentId() {
        return 'DOC_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }
});