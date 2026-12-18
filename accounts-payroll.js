    // ===== Accounts, payroll, analytics (added) =====
    // NOTE: demo-only auth. Data lives in this browser's localStorage, so it is not real security.
    const hash = s => { let x = 5381; for (const c of 'aq4' + s) x = ((x << 5) + x + c.charCodeAt(0)) | 0; return 'h' + x; };
    const RX = {
        name: /^[A-Za-z\u00C0-\u00FF][A-Za-z\u00C0-\u00FF .-]{1,29}$/,
        user: /^[a-z0-9_]{4,20}$/,
        loginUser: /^[a-z0-9_]{1,20}$/,
        pass: /^(?=.*[A-Za-z])(?=.*\d)\S{6,30}$/
    };
    const clean = t => t.replace(/[<>&"'`]/g, '').trim();
    const peso = n => '\u20B1' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    state.employees = JSON.parse(localStorage.getItem('aqua_employees')) || [
        { name: 'Mateo (Delivery Driver)', rate: 75, deduction: 0 },
        { name: 'Kian (Filtration Tech)', rate: 75, deduction: 0 },
        { name: 'Bea (Front Cashier)', rate: 75, deduction: 0 }
    ];
    state.users = JSON.parse(localStorage.getItem('aqua_users')) || [
        { username: 'admin', pass: hash('admin123'), role: 'admin', employee: null, display: 'Station Manager' },
        { username: 'mateo', pass: hash('crew123'), role: 'employee', employee: 'Mateo (Delivery Driver)', display: 'Mateo' },
        { username: 'kian', pass: hash('crew123'), role: 'employee', employee: 'Kian (Filtration Tech)', display: 'Kian' },
        { username: 'bea', pass: hash('crew123'), role: 'employee', employee: 'Bea (Front Cashier)', display: 'Bea' }
    ];
    const saveAccounts = () => {
        localStorage.setItem('aqua_employees', JSON.stringify(state.employees));
        localStorage.setItem('aqua_users', JSON.stringify(state.users));
    };
    if (!state.users.some(x => x.username === 'superadmin')) {
        state.users.push({ username: 'superadmin', pass: hash('super123'), role: 'superadmin', employee: null, display: 'Super Admin' });
        saveAccounts();
    }
    const empOf = n => state.employees.find(e => e.name === n);
    const rateOf = n => (empOf(n) || { rate: 0 }).rate;
    const newEmployeeId = () => `emp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const employeeOwnerKey = name => (empOf(name) || {}).employeeId || `legacy:${name}`;
    const leaveRequestOwnerKey = request => request.employeeId || employeeOwnerKey(request.employee);
    const leaveMatchesEmployee = (request, name) => leaveRequestOwnerKey(request) === employeeOwnerKey(name);
    let me = null;

    const identityFlow = { idPassed: false, facePassed: false, idType: '', fields: null, idFace: null, captures: [], stream: null, pose: 0, pendingUser: null, matchDistance: null, objectUrl: null, backObjectUrl: null, qrDetected: false, qrSource: 'front' };
    const identityPoses = ['Look straight at the camera', 'Turn your face slightly to the left', 'Turn your face slightly to the right', 'Move a little closer', 'Move slightly farther away'];
    const faceModelUrl = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model/';
    let faceModelsPromise = null;

    function setIdentityStep(step) {
        ['id', 'face', 'info', 'result'].forEach(name => {
            document.getElementById(`identity-step-${name}`).classList.toggle('hidden', name !== step);
            document.getElementById(`identity-progress-${name}`).className = name === step ? 'text-sky-700' : identityFlow[`${name}Passed`] ? 'text-emerald-700' : 'text-slate-400';
        });
    }
    function identityNotice(id, message, success = false) {
        const el = document.getElementById(id);
        el.textContent = message;
        el.className = `text-xs rounded-xl p-3 ${success ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`;
    }
    function stopIdentityCamera() {
        if (identityFlow.stream) identityFlow.stream.getTracks().forEach(track => track.stop());
        identityFlow.stream = null;
        const video = document.getElementById('identity-camera');
        if (video) video.srcObject = null;
    }
    function clearIdentityImage() {
        if (identityFlow.objectUrl) URL.revokeObjectURL(identityFlow.objectUrl);
        if (identityFlow.backObjectUrl) URL.revokeObjectURL(identityFlow.backObjectUrl);
        identityFlow.objectUrl = null;
        identityFlow.backObjectUrl = null;
        document.getElementById('identity-id-preview').removeAttribute('src');
        document.getElementById('identity-id-preview').classList.add('hidden');
        document.getElementById('identity-id-back-preview').removeAttribute('src');
        document.getElementById('identity-id-back-preview').classList.add('hidden');
    }
    function toggleNationalIdBackInput(type) {
        const isNationalId = type === 'Philippine National ID';
        document.getElementById('identity-qr-source-wrap').classList.toggle('hidden', !isNationalId);
        const source = document.getElementById('identity-qr-source');
        if (!isNationalId) source.value = 'front';
        toggleNationalIdQrSource(source.value);
    }
    function toggleNationalIdQrSource(source) {
        const useBackImage = source === 'back';
        document.getElementById('identity-back-upload-wrap').classList.toggle('hidden', !useBackImage);
        document.getElementById('identity-id-back-file').required = false;
        identityFlow.qrSource = useBackImage ? 'back' : 'front';
        if (!useBackImage) {
            document.getElementById('identity-id-back-file').value = '';
            if (identityFlow.backObjectUrl) URL.revokeObjectURL(identityFlow.backObjectUrl);
            identityFlow.backObjectUrl = null;
            document.getElementById('identity-id-back-preview').removeAttribute('src');
            document.getElementById('identity-id-back-preview').classList.add('hidden');
            identityFlow.qrDetected = false;
        }
    }
    function previewNationalIdBack(input) {
        const preview = document.getElementById('identity-id-back-preview');
        if (identityFlow.backObjectUrl) URL.revokeObjectURL(identityFlow.backObjectUrl);
        identityFlow.backObjectUrl = null;
        preview.removeAttribute('src');
        preview.classList.add('hidden');
        const file = input.files[0];
        if (!file || !file.type.startsWith('image/')) return;
        identityFlow.backObjectUrl = URL.createObjectURL(file);
        preview.src = identityFlow.backObjectUrl;
        preview.classList.remove('hidden');
    }
    async function detectIdentityQr(file) {
        const image = await createImageBitmap(file);
        try {
            if ('BarcodeDetector' in window) {
                try {
                    const detector = new BarcodeDetector({ formats: ['qr_code'] });
                    if ((await detector.detect(image)).length) return true;
                } catch (error) {
                    // Fall back to jsQR when native QR detection is unavailable for this image/browser.
                }
            }
            const jsQR = await loadIdentityLibrary('https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js', 'jsQR');
            const scale = Math.min(2, 2200 / Math.max(image.width, image.height));
            const imageWidth = Math.round(image.width * scale), imageHeight = Math.round(image.height * scale);
            for (const rotation of [0, 90, 180, 270]) {
                const sideways = rotation % 180 !== 0;
                const canvas = document.createElement('canvas');
                canvas.width = sideways ? imageHeight : imageWidth;
                canvas.height = sideways ? imageWidth : imageHeight;
                const context = canvas.getContext('2d', { willReadFrequently: true });
                context.filter = 'grayscale(1) contrast(1.35) brightness(1.05)';
                context.translate(canvas.width / 2, canvas.height / 2);
                context.rotate(rotation * Math.PI / 180);
                context.drawImage(image, -imageWidth / 2, -imageHeight / 2, imageWidth, imageHeight);
                const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
                const result = jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'attemptBoth' });
                if (result && result.data) return true;
            }
            return false;
        } finally {
            image.close();
        }
    }
    function resetIdentityWizard() {
        stopIdentityCamera();
        clearIdentityImage();
        Object.assign(identityFlow, { idPassed: false, facePassed: false, idType: '', fields: null, idFace: null, captures: [], pose: 0, pendingUser: null, matchDistance: null });
        document.getElementById('identity-id-file').value = '';
        document.getElementById('identity-id-back-file').value = '';
        document.getElementById('identity-id-back-file').required = false;
        document.getElementById('identity-id-type').value = '';
        document.getElementById('identity-qr-source').value = 'front';
        identityFlow.qrSource = 'front';
        document.getElementById('identity-qr-source-wrap').classList.add('hidden');
        document.getElementById('identity-back-upload-wrap').classList.add('hidden');
        document.getElementById('identity-consent').checked = false;
        document.getElementById('identity-scan-status').className = 'hidden text-xs rounded-xl p-3';
        document.getElementById('identity-face-status').className = 'hidden text-xs rounded-xl p-3';
        document.getElementById('identity-camera-button').classList.remove('hidden');
        document.getElementById('identity-capture-button').classList.add('hidden');
        identityFlow.qrDetected = false;
        setIdentityStep('id');
    }
    function loadIdentityLibrary(src, globalName) {
        if (window[globalName]) return Promise.resolve(window[globalName]);
        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src;
            script.async = true;
            script.onload = () => window[globalName] ? resolve(window[globalName]) : reject(new Error(`${globalName} did not initialize`));
            script.onerror = () => reject(new Error('Could not download the verification library. Check your connection and retry.'));
            document.head.appendChild(script);
        });
    }
    async function loadFaceModels() {
        const faceapi = await loadIdentityLibrary('https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/dist/face-api.js', 'faceapi');
        if (!faceModelsPromise) {
            faceModelsPromise = Promise.all([faceapi.nets.ssdMobilenetv1.loadFromUri(faceModelUrl), faceapi.nets.faceLandmark68Net.loadFromUri(faceModelUrl), faceapi.nets.faceRecognitionNet.loadFromUri(faceModelUrl)]);
        }
        try {
            await faceModelsPromise;
        } catch (error) {
            faceModelsPromise = null;
            throw error;
        }
        return faceapi;
    }
    function readOcrField(lines, labels) {
        const pattern = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${labels})(?:\\s*\\/\\s*(?:${labels}))?\\s*[:#-]?\\s*(.*)$`, 'iu');
        for (let index = 0; index < lines.length; index++) {
            const match = lines[index].match(pattern);
            if (!match) continue;
            const value = match[1].trim();
            if (value) return value;
            for (let next = index + 1; next < Math.min(lines.length, index + 3); next++) {
                if (lines[next] && !/^(?:date|birth|address|name|sex|gender|nationality|expiry|expiration|license|passport|id\s*(?:no|number)|petsa|kapanganakan|tirahan|pangalan|apelyido|gitnang|pcn|crn)/i.test(lines[next])) return lines[next].trim();
            }
        }
        if (/BIRTH|DOB|KAPANGANAKAN/i.test(labels)) {
            const today = new Date().toISOString().slice(0, 10);
            return lines.map(normalizeOcrDate).filter(date => date && date <= today && Number(date.slice(0, 4)) >= new Date().getFullYear() - 120).sort()[0] || '';
        }
        return '';
    }
    function normalizeOcrDate(value) {
        const numeric = value.match(/\b(\d{1,2})[\/.\- ](\d{1,2})[\/.\- ](\d{4})\b/);
        if (numeric) {
            const [, first, second, year] = numeric;
            const month = Number(first) > 12 ? Number(second) : Number(first);
            const day = Number(first) > 12 ? Number(first) : Number(second);
            const candidate = new Date(Date.UTC(Number(year), month - 1, day));
            return candidate.getUTCFullYear() === Number(year) && candidate.getUTCMonth() === month - 1 && candidate.getUTCDate() === day ? candidate.toISOString().slice(0, 10) : '';
        }
        const iso = value.match(/\b(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})\b/);
        if (iso) return normalizeOcrDate(`${iso[3]}/${iso[2]}/${iso[1]}`);
        const monthNames = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12, ENERO: 1, PEBRERO: 2, MARSO: 3, ABRIL: 4, MAYO: 5, HUNYO: 6, HULYO: 7, AGOSTO: 8, SETYEMBRE: 9, OKTUBRE: 10, NOBYEMBRE: 11, DISYEMBRE: 12 };
        const monthPattern = Object.keys(monthNames).sort((a, b) => b.length - a.length).join('|');
        const normalized = value.toUpperCase().replace(/[.,/]+/g, ' ').replace(/\s+/g, ' ').trim();
        const dayFirst = normalized.match(new RegExp(`\\b(\\d{1,2})\\s+(${monthPattern})[A-Z]*\\s+(\\d{4})\\b`));
        const monthFirst = normalized.match(new RegExp(`\\b(${monthPattern})[A-Z]*\\s+(\\d{1,2})[,]?\\s+(\\d{4})\\b`));
        const named = dayFirst || monthFirst;
        if (!named) return '';
        const day = Number(dayFirst ? named[1] : named[2]);
        const month = monthNames[dayFirst ? named[2] : named[1]];
        const year = Number(named[3]);
        const date = new Date(Date.UTC(year, month - 1, day));
        return date.getUTCDate() === day && date.getUTCMonth() === month - 1 ? date.toISOString().slice(0, 10) : '';
    }
    function readOcrFieldWithContinuation(lines, labels, maxContinuationLines = 3) {
        const pattern = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${labels})(?:\\s*\\/\\s*(?:${labels}))?\\s*[:#-]?\\s*(.*)$`, 'iu');
        for (let index = 0; index < lines.length; index++) {
            const match = lines[index].match(pattern);
            if (!match) continue;
            const values = match[1].trim() ? [match[1].trim()] : [];
            for (let next = index + 1; next <= index + maxContinuationLines && next < lines.length; next++) {
                const line = lines[next].trim();
                if (!line || /^(?:date|birth|address|name|sex|gender|nationality|expiry|expiration|license|passport|id\s*(?:no|number)|petsa|kapanganakan|tirahan|pangalan|apelyido|gitnang|pcn|crn|digital\s+id)/i.test(line)) break;
                if (normalizeOcrDate(line) || /^\d{12,16}$/.test(line)) break;
                values.push(line);
            }
            return values.join(' ').trim();
        }
        return readOcrField(lines, labels);
    }
    function extractIdentityFields(rawText) {
        const lines = rawText.split(/\r?\n/).map(line => line.replace(/[^\p{L}\p{N}#:/.,'()\- ]/gu, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
        let name = readOcrField(lines, 'FULL\\s+NAME|COMPLETE\\s+NAME');
        if (!name) {
            const first = readOcrField(lines, 'FIRST\\s+NAME|GIVEN(?:\\s+NAMES?)?|MGA\\s+PANGALAN|PANGALAN');
            const middle = readOcrField(lines, 'MIDDLE(?:\\s+NAME|\\s+INITIAL)?|GITNANG(?:\\s+APELYIDO)?');
            const last = readOcrField(lines, 'LAST\\s+NAME|SURNAME|APELYIDO');
            name = [first, middle, last].filter(Boolean).join(' ');
            if (!name) name = readOcrField(lines, 'NAME');
        }
        let dobText = readOcrField(lines, 'DATE\\s+OF\\s+BIRTH|BIRTH\\s+DATE|DOB|PETSA\\s+NG\\s+KAPANGANAKAN');
        if (!normalizeOcrDate(dobText)) {
            const today = new Date().toISOString().slice(0, 10);
            dobText = lines.map(normalizeOcrDate).filter(date => date && date <= today && Number(date.slice(0, 4)) >= new Date().getFullYear() - 120).sort()[0] || '';
        }
        const address = readOcrFieldWithContinuation(lines, 'ADDRESS|RESIDENCE|TIRAHAN');
        let idNumber = readOcrField(lines, 'DIGITAL\\s+ID\\s+NUMBER|DIGITAL\\s+ID\\s+NO');
        if (!idNumber) idNumber = readOcrField(lines, 'ID\\s*(?:NO|NUMBER)|ID\\s*CARD\\s*NO|PCN|CRN|PASSPORT\\s*(?:NO|NUMBER)|LICENSE\\s*(?:NO|NUMBER)');
        if (!idNumber) {
            const pcnLine = lines.find(line => /(?:\d[ -]?){12,16}/.test(line) && !normalizeOcrDate(line));
            if (pcnLine) idNumber = (pcnLine.match(/(?:\d[ -]?){12,16}/) || [''])[0].trim();
        }
        const expiryText = readOcrField(lines, 'DATE\\s+OF\\s+EXPIRY|EXPIRY\\s+DATE|EXPIRATION\\s+DATE|EXPIRES|PETSA\\s+NG\\s+PAGKAWALA');
        return { fullName: name.replace(/^(?:FULL\s+)?NAME\s*[:#-]?\s*/i, '').trim(), dateOfBirth: normalizeOcrDate(dobText), address: address.replace(/^ADDRESS\s*[:#-]?\s*/i, '').trim(), idNumber: idNumber.replace(/^(?:ID|PCN|CRN|PASSPORT|LICENSE).{0,12}[:#-]?\s*/i, '').trim(), expirationDate: normalizeOcrDate(expiryText) };
    }
    async function prepareOcrImage(file) {
        const image = await createImageBitmap(file);
        const scale = Math.min(2, 2400 / image.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        const context = canvas.getContext('2d');
        context.filter = 'grayscale(1) contrast(1.25) brightness(1.05)';
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        image.close();
        return canvas;
    }
    async function scanIdentityId() {
        const file = document.getElementById('identity-id-file').files[0], type = document.getElementById('identity-id-type').value;
        const backFile = document.getElementById('identity-id-back-file').files[0];
        const qrFile = identityFlow.qrSource === 'back' ? backFile : file;
        if (!document.getElementById('identity-consent').checked) return identityNotice('identity-scan-status', 'Consent is required before processing this image.');
        if (!type) return identityNotice('identity-scan-status', 'Choose one of the supported ID types first.');
        if (!file || !file.type.startsWith('image/') || file.size > 12 * 1024 * 1024) return identityNotice('identity-scan-status', 'Upload a clear image file no larger than 12 MB.');
        if (identityFlow.qrSource === 'back' && (!backFile || !backFile.type.startsWith('image/') || backFile.size > 12 * 1024 * 1024)) return identityNotice('identity-scan-status', 'Upload the separate back image with a full, clear QR code.');
        identityFlow.idPassed = false;
        identityFlow.facePassed = false;
        identityFlow.idFace = null;
        identityFlow.fields = null;
        identityFlow.captures = [];
        identityFlow.qrDetected = false;
        identityFlow.idType = type;
        setIdentityStep('id');
        const preview = document.getElementById('identity-id-preview');
        clearIdentityImage();
        identityFlow.objectUrl = URL.createObjectURL(file);
        preview.src = identityFlow.objectUrl;
        preview.classList.remove('hidden');
        if (backFile) {
            identityFlow.backObjectUrl = URL.createObjectURL(backFile);
            const backPreview = document.getElementById('identity-id-back-preview');
            backPreview.src = identityFlow.backObjectUrl;
            backPreview.classList.remove('hidden');
        }
        const button = document.getElementById('identity-scan-button');
        button.disabled = true;
        button.textContent = 'Scanning ID...';
        try {
            if (type === 'Philippine National ID') {
                identityFlow.qrDetected = await detectIdentityQr(qrFile);
                if (!identityFlow.qrDetected) throw new Error(`QR not detected on the selected ${identityFlow.qrSource === 'back' ? 'back image' : 'ID image'}. Choose the other QR location or upload a clear, uncropped image with no glare. Local detection does not authenticate the ID.`);
            }
            const tesseract = await loadIdentityLibrary('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js', 'Tesseract');
            const ocrImage = await prepareOcrImage(file);
            const worker = await tesseract.createWorker('eng');
            const candidates = [];
            try {
                for (const pageMode of [tesseract.PSM.SPARSE_TEXT, tesseract.PSM.SINGLE_BLOCK]) {
                    try {
                        await worker.setParameters({ tessedit_pageseg_mode: pageMode });
                        const result = await worker.recognize(ocrImage);
                        const fields = extractIdentityFields(result.data.text || '', type);
                        const requiredFieldCount = ['fullName', 'dateOfBirth', 'address', 'idNumber'].filter(key => fields[key]).length;
                        candidates.push({ fields, requiredFieldCount, confidence: result.data.confidence || 0 });
                    } catch (error) {
                        continue;
                    }
                }
            } finally {
                await worker.terminate();
            }
            if (!candidates.length) throw new Error('OCR could not process this image. Try another image format or retake the ID photo.');
            candidates.sort((a, b) => b.requiredFieldCount - a.requiredFieldCount || b.confidence - a.confidence);
            const fields = Object.assign({}, candidates[0].fields);
            ['fullName', 'dateOfBirth', 'address', 'idNumber', 'expirationDate'].forEach(key => {
                if (!fields[key]) fields[key] = candidates.find(candidate => candidate.fields[key])?.fields[key] || '';
            });
            const missing = ['fullName', 'dateOfBirth', 'address', 'idNumber'].filter(key => !fields[key]);
            if (fields.dateOfBirth && fields.dateOfBirth > localDateKey(new Date())) missing.push('valid date of birth');
            if (fields.expirationDate && fields.expirationDate < localDateKey(new Date())) missing.push('unexpired ID');
            if (missing.length) throw new Error(`Could not read required fields: ${missing.join(', ')}. Retake the photo with all text sharp, flat, and well lit.`);
            const faceapi = await loadFaceModels();
            const detections = await faceapi.detectAllFaces(preview, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.35 })).withFaceLandmarks().withFaceDescriptors();
            if (detections.length !== 1) throw new Error('Could not find exactly one clear face photo on this ID. Upload a sharper, uncropped image and retry.');
            identityFlow.fields = fields;
            identityFlow.idFace = detections[0].descriptor;
            identityFlow.idPassed = true;
            identityNotice('identity-scan-status', `ID text scanned and required fields are readable. The ID photo face was detected.${identityFlow.qrDetected ? ` QR detected on selected ${identityFlow.qrSource === 'back' ? 'back image' : 'ID image'}; authenticity is not verified.` : ' Authenticity is not confirmed.'}`, true);
            setIdentityStep('face');
            document.getElementById('identity-face-prompt').textContent = 'Select Start camera to begin the guided capture.';
        } catch (error) {
            identityNotice('identity-scan-status', error.message || 'The scan failed. Check the image and retry.');
        } finally {
            button.disabled = false;
            button.textContent = 'Scan ID again';
        }
    }
    async function startIdentityCamera() {
        if (!identityFlow.idPassed || !identityFlow.idFace) return;
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return identityNotice('identity-face-status', 'Camera access requires HTTPS or localhost and a supported browser.');
        const button = document.getElementById('identity-camera-button');
        button.disabled = true;
        button.textContent = 'Starting...';
        try {
            const faceapi = await loadFaceModels();
            identityFlow.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
            const video = document.getElementById('identity-camera');
            video.srcObject = identityFlow.stream;
            await video.play();
            identityFlow.pose = 0;
            identityFlow.captures = [];
            document.getElementById('identity-face-prompt').textContent = `${identityPoses[identityFlow.pose]}. Keep your whole face visible with even lighting.`;
            button.classList.add('hidden');
            document.getElementById('identity-capture-button').classList.remove('hidden');
        } catch (error) {
            stopIdentityCamera();
            identityNotice('identity-face-status', error.name === 'NotAllowedError' ? 'Camera permission was denied. Allow camera access and retry.' : error.message || 'Could not start the camera. Retry capture.');
        } finally {
            button.disabled = false;
            button.textContent = 'Start camera';
        }
    }
    async function captureIdentityPose() {
        const video = document.getElementById('identity-camera');
        if (!identityFlow.stream || !video.videoWidth) return identityNotice('identity-face-status', 'Camera is not ready. Start it again and retry.');
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        const faceapi = window.faceapi;
        let detections;
        try {
            detections = await faceapi.detectAllFaces(canvas, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.4 })).withFaceLandmarks().withFaceDescriptors();
        } catch (error) {
            return identityNotice('identity-face-status', 'Face capture failed. Check the camera and retry this pose.');
        }
        if (detections.length !== 1) return identityNotice('identity-face-status', 'Capture needs exactly one clear, fully visible face. Adjust lighting or distance and retry this pose.');
        identityFlow.captures.push(detections[0].descriptor);
        identityFlow.pose++;
        if (identityFlow.pose < identityPoses.length) {
            document.getElementById('identity-face-prompt').textContent = `${identityPoses[identityFlow.pose]}. Keep your whole face visible with even lighting.`;
            identityNotice('identity-face-status', `${identityFlow.pose} of ${identityPoses.length} captures complete.`, true);
            return;
        }
        stopIdentityCamera();
        const distances = identityFlow.captures.map(descriptor => faceapi.euclideanDistance(identityFlow.idFace, descriptor)).sort((a, b) => a - b);
        identityFlow.matchDistance = distances.slice(0, 3).reduce((total, distance) => total + distance, 0) / Math.min(3, distances.length);
        if (!Number.isFinite(identityFlow.matchDistance) || identityFlow.matchDistance > 0.6) {
            identityFlow.facePassed = false;
            document.getElementById('identity-face-prompt').textContent = 'Face comparison did not match. Retry with better lighting and a clear ID photo.';
            document.getElementById('identity-camera-button').classList.remove('hidden');
            document.getElementById('identity-capture-button').classList.add('hidden');
            return identityNotice('identity-face-status', `Face mismatch (similarity distance ${identityFlow.matchDistance.toFixed(2)}). Your images were not saved. Retry capture.`, false);
        }
        identityFlow.facePassed = true;
        document.getElementById('identity-face-prompt').textContent = 'Face comparison passed.';
        document.getElementById('identity-camera-button').classList.add('hidden');
        document.getElementById('identity-capture-button').classList.add('hidden');
        document.getElementById('identity-face-status').className = 'hidden text-xs rounded-xl p-3';
        populateIdentityReview();
        setIdentityStep('info');
    }
    function retryIdentityFace() {
        stopIdentityCamera();
        identityFlow.facePassed = false;
        identityFlow.captures = [];
        identityFlow.pose = 0;
        document.getElementById('identity-camera-button').classList.remove('hidden');
        document.getElementById('identity-capture-button').classList.add('hidden');
        document.getElementById('identity-face-prompt').textContent = 'Select Start camera to retry the guided capture.';
        document.getElementById('identity-face-status').className = 'hidden text-xs rounded-xl p-3';
        if (identityFlow.idPassed) setIdentityStep('face');
    }
    function populateIdentityReview() {
        const fields = identityFlow.fields;
        document.getElementById('reg-name').value = fields.fullName;
        document.getElementById('identity-dob').value = fields.dateOfBirth;
        document.getElementById('identity-address').value = fields.address;
        document.getElementById('identity-number').value = fields.idNumber;
        document.getElementById('identity-expiry').value = fields.expirationDate;
        updateIdentityAge();
    }
    function updateIdentityAge() {
        const value = document.getElementById('identity-dob').value;
        if (!value) return document.getElementById('identity-age').value = '';
        const birth = new Date(`${value}T00:00:00`), today = new Date();
        let age = today.getFullYear() - birth.getFullYear();
        if (today < new Date(today.getFullYear(), birth.getMonth(), birth.getDate())) age--;
        document.getElementById('identity-age').value = Number.isFinite(age) && age >= 0 ? age : '';
    }
    function finishIdentityRegistration() {
        if (!identityFlow.pendingUser || !identityFlow.idPassed || !identityFlow.facePassed) return;
        stopIdentityCamera();
        clearIdentityImage();
        startSession(identityFlow.pendingUser);
        document.getElementById('register-form').reset();
        resetIdentityWizard();
    }

    // ----- Auth -----
    function authTab(t) {
        stopIdentityCamera();
        document.getElementById('register-form').reset();
        resetIdentityWizard();
        const on = 'bg-white text-sky-700 shadow-sm', off = 'text-slate-500';
        document.getElementById('login-form').classList.toggle('hidden', t !== 'login');
        document.getElementById('register-form').classList.toggle('hidden', t !== 'register');
        document.getElementById('auth-tab-login').className = 'py-2 rounded-xl text-sm font-bold ' + (t === 'login' ? on : off);
        document.getElementById('auth-tab-register').className = 'py-2 rounded-xl text-sm font-bold ' + (t === 'register' ? on : off);
        document.getElementById('auth-tab-login').innerText = 'Log in';
        document.getElementById('auth-tab-register').innerText = 'Register';
        authError('');
    }
    function authError(msg) {
        const el = document.getElementById('auth-error');
        el.innerText = msg; el.classList.toggle('hidden', !msg);
    }
    function doLogin(e) {
        e.preventDefault();
        const u = document.getElementById('login-user').value.trim().toLowerCase();
        if (!RX.loginUser.test(u)) return authError('Usernames only use letters, numbers and underscore.');
        const p = document.getElementById('login-pass').value;
        const user = state.users.find(x => x.username === u && x.pass === hash(p));
        if (!user) return authError('Wrong username or password. Check both and try again.');
        startSession(user);
    }
    function doRegister(e) {
        e.preventDefault();
        if (!identityFlow.idPassed || !identityFlow.facePassed || !identityFlow.fields) {
            authError('Complete the ID scan and face match before submitting registration.');
            setIdentityStep(identityFlow.idPassed ? 'face' : 'id');
            return;
        }
        const display = clean(document.getElementById('reg-name').value);
        const pos = document.getElementById('reg-pos').value;
        const username = clean(document.getElementById('reg-user').value).toLowerCase();
        const p1 = document.getElementById('reg-pass').value, p2 = document.getElementById('reg-pass2').value;
        const dob = document.getElementById('identity-dob').value;
        const idNumber = document.getElementById('identity-number').value.trim();
        const address = document.getElementById('identity-address').value.trim();
        if (!RX.name.test(display)) return authError('Name must be 2\u201330 letters (spaces, dots and hyphens allowed).');
        if (!dob || !address || !idNumber) return authError('Review and complete the required personal information fields.');
        if (document.getElementById('identity-expiry').value && document.getElementById('identity-expiry').value < localDateKey(new Date())) return authError('This ID appears to be expired. Use a valid, unexpired ID.');
        if (!RX.user.test(username)) return authError('Username must be 4\u201320 characters: lowercase letters, numbers or underscore.');
        if (state.users.some(x => x.username === username)) return authError('That username is taken. Pick another one.');
        if (!RX.pass.test(p1)) return authError('Password needs 6\u201330 characters with at least one letter and one number, and no spaces.');
        if (p1 !== p2) return authError('Passwords do not match.');
        const employee = `${display} (${pos})`;
        if (!empOf(employee)) state.employees.push({ employeeId: newEmployeeId(), name: employee, rate: 75, deduction: 0 });
        const user = { username, pass: hash(p1), role: 'employee', employee, employeeId: empOf(employee).employeeId, display };
        state.users.push(user);
        saveAccounts();
        const verification = { id: `identity_${Date.now()}`, username, idType: identityFlow.idType, idScan: 'passed', faceMatch: 'passed', qrDetected: identityFlow.qrDetected, verifiedAt: new Date().toISOString(), method: 'browser OCR, QR presence detection, and face-descriptor comparison' };
        const records = JSON.parse(localStorage.getItem('aqua_identity_records') || '[]');
        records.unshift(verification);
        localStorage.setItem('aqua_identity_records', JSON.stringify(records.slice(0, 200)));
        identityFlow.pendingUser = user;
        document.getElementById('identity-final-result').textContent = `ID scan and face comparison passed for ${display}. Verification reference: ${verification.id}.`;
        setIdentityStep('result');
        stopIdentityCamera();
        clearIdentityImage();
        identityFlow.fields = null;
        identityFlow.idFace = null;
        identityFlow.captures = [];
        identityFlow.idType = '';
        identityFlow.matchDistance = null;
        document.getElementById('register-form').reset();
    }
    function startSession(user) {
        localStorage.setItem('aqua_session', user.username);
        applyUser(user);
        showToast('Welcome', `Logged in as ${user.display}.`, 'sky');
    }
    function applyUser(user) {
        me = user;
        document.getElementById('auth-overlay').classList.add('hidden');
        document.getElementById('user-bar').classList.remove('hidden');
        document.getElementById('user-bar-name').innerText = user.display;
        document.getElementById('user-bar-role').innerText = user.role === 'superadmin' ? '(Super Admin)' : user.role === 'admin' ? '(Manager)' : '(Crew)';
        const isAdmin = user.role !== 'employee';
        document.getElementById('role-switcher').classList.toggle('hidden', !isAdmin);
        document.getElementById('employee-select-wrap').classList.toggle('hidden', !isAdmin);
        renderEmployeeSelect();
        changeActiveEmployee(isAdmin ? state.currentEmployee : user.employee);
        admSwitch('overview');
        switchRole(isAdmin ? 'admin' : 'employee');
    }
    function doLogout() {
        localStorage.removeItem('aqua_session');
        clearIdentityImage();
        Object.assign(identityFlow, { idPassed: false, facePassed: false, fields: null, idFace: null, captures: [], pendingUser: null, matchDistance: null });
        me = null;
        document.getElementById('login-form').reset();
        document.getElementById('user-bar').classList.add('hidden');
        document.getElementById('auth-overlay').classList.remove('hidden');
        authTab('login');
    }
    function renderEmployeeSelect() {
        const sel = document.getElementById('employee-select');
        sel.innerHTML = state.employees.map(e => `<option value="${e.name}">${e.name}</option>`).join('');
        sel.value = state.currentEmployee;
    }

    // ----- Admin tabs -----
    let admTab = 'overview', charts = {};
    function admSwitch(t) {
        admTab = t;
        document.querySelectorAll('[data-adm]').forEach(el => el.classList.toggle('hidden', el.dataset.adm !== t));
        document.querySelectorAll('.adm-tab').forEach(b => {
            b.className = 'adm-tab px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition-all ' +
                (b.dataset.t === t ? 'bg-sky-600 text-white shadow' : 'text-slate-600 hover:bg-sky-50');
        });
        renderAdminExtras();
    }
    function renderAdminExtras() {
        const st = document.getElementById('stat-staff');
        if (st) st.innerText = state.employees.length;
        if (admTab === 'payroll') renderPayroll();
        if (admTab === 'analytics') renderAnalytics();
    }

    // ----- Payroll -----
    function payrollRows() {
        const from = document.getElementById('pay-from').value, to = document.getElementById('pay-to').value;
        return state.employees.map(e => {
            const logs = state.timeLogs.filter(l => l.employee === e.name && (!from || l.date >= from) && (!to || l.date <= to));
            const hours = logs.reduce((a, l) => a + l.durationSeconds, 0) / 3600;
            const gross = hours * e.rate;
            return { e, shifts: logs.length, hours, gross, net: Math.max(0, gross - e.deduction) };
        });
    }
    function renderPayroll() {
        const rows = payrollRows();
        document.getElementById('payroll-tbody').innerHTML = rows.map(r => `
            <tr class="hover:bg-sky-50/50">
                <td class="py-3 px-3 font-bold text-slate-800">${r.e.name}</td>
                <td class="py-3 px-3">${r.shifts}</td>
                <td class="py-3 px-3">${r.hours.toFixed(2)}</td>
                <td class="py-3 px-3"><input type="number" min="0" step="0.5" value="${r.e.rate}" onchange="setPayField('${r.e.name}','rate',this.value)" class="inp !w-24 !py-1.5"></td>
                <td class="py-3 px-3">${peso(r.gross)}</td>
                <td class="py-3 px-3"><input type="number" min="0" step="1" value="${r.e.deduction}" onchange="setPayField('${r.e.name}','deduction',this.value)" class="inp !w-28 !py-1.5"></td>
                <td class="py-3 px-3 font-extrabold text-sky-700">${peso(r.net)}</td>
            </tr>`).join('');
        const t = k => rows.reduce((a, r) => a + r[k], 0);
        document.getElementById('payroll-tfoot').innerHTML = `
            <tr class="border-t-2 border-slate-200 font-extrabold text-slate-900">
                <td class="py-3 px-3">Total</td><td class="py-3 px-3">${t('shifts')}</td><td class="py-3 px-3">${t('hours').toFixed(2)}</td>
                <td></td><td class="py-3 px-3">${peso(t('gross'))}</td><td></td><td class="py-3 px-3 text-sky-700">${peso(t('net'))}</td>
            </tr>`;
    }
    function setPayField(name, field, val) {
        const e = empOf(name);
        e[field] = Math.max(0, parseFloat(val) || 0);
        saveAccounts(); renderPayroll();
    }
    function exportPayrollCSV() {
        const from = document.getElementById('pay-from').value, to = document.getElementById('pay-to').value;
        const lines = ['Crew,Shifts,Hours,Rate per hour,Gross,Deductions,Net pay'];
        payrollRows().forEach(r => lines.push([`"${r.e.name}"`, r.shifts, r.hours.toFixed(2), r.e.rate, r.gross.toFixed(2), r.e.deduction, r.net.toFixed(2)].join(',')));
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
        a.download = `aqua-four-payroll_${from || 'start'}_to_${to || 'latest'}.csv`;
        a.click();
        showToast('Payroll Exported', 'CSV file downloaded.', 'sky');
    }

    // ----- Analytics -----
    function drawChart(id, cfg) {
        if (charts[id]) charts[id].destroy();
        cfg.options = Object.assign({ responsive: true, maintainAspectRatio: false }, cfg.options || {});
        charts[id] = new Chart(document.getElementById(id), cfg);
    }
    function renderAnalytics() {
        if (typeof Chart === 'undefined') return;
        const rows = payrollRows.call(null);
        const logs = state.timeLogs, totalH = logs.reduce((a, l) => a + l.durationSeconds, 0) / 3600;
        const reqs = state.leaveRequests, decided = reqs.filter(r => r.status !== 'Pending');
        const kpi = (icon, label, val) => `<div class="bg-white p-5 rounded-3xl border border-sky-100 shadow-sm"><i class="fa-solid ${icon} text-sky-500"></i><p class="text-xs font-bold text-slate-400 mt-2">${label}</p><h3 class="text-2xl font-black text-slate-800">${val}</h3></div>`;
        document.getElementById('kpi-grid').innerHTML =
            kpi('fa-hourglass-half', 'Average shift length', (logs.length ? totalH / logs.length : 0).toFixed(1) + 'h') +
            kpi('fa-peso-sign', 'Total gross payroll', peso(rows.reduce((a, r) => a + r.gross, 0))) +
            kpi('fa-circle-check', 'Leave approval rate', decided.length ? Math.round(decided.filter(r => r.status === 'Approved').length / decided.length * 100) + '%' : 'n/a');

        const hoursBy = n => logs.filter(l => l.employee === n).reduce((a, l) => a + l.durationSeconds, 0) / 3600;
        const names = state.employees.map(e => e.name.split(' ')[0]);
        drawChart('chart-crew', { type: 'bar', data: { labels: names, datasets: [{ label: 'Hours', data: state.employees.map(e => +hoursBy(e.name).toFixed(1)), backgroundColor: '#0ea5e9', borderRadius: 8 }] }, options: { plugins: { legend: { display: false } } } });
        drawChart('chart-pay', { type: 'bar', data: { labels: names, datasets: [{ label: 'Gross pay (PHP)', data: state.employees.map(e => +(hoursBy(e.name) * e.rate).toFixed(2)), backgroundColor: '#0369a1', borderRadius: 8 }] }, options: { plugins: { legend: { display: false } } } });

        const byDay = {};
        logs.forEach(l => byDay[l.date] = (byDay[l.date] || 0) + l.durationSeconds / 3600);
        const days = Object.keys(byDay).sort().slice(-7);
        drawChart('chart-daily', { type: 'line', data: { labels: days, datasets: [{ label: 'Hours', data: days.map(d => +byDay[d].toFixed(1)), borderColor: '#0284c7', backgroundColor: '#0ea5e933', fill: true, tension: .3 }] }, options: { plugins: { legend: { display: false } } } });

        const cnt = s => reqs.filter(r => r.status === s).length;
        drawChart('chart-leave', { type: 'doughnut', data: { labels: ['Pending', 'Approved', 'Rejected'], datasets: [{ data: [cnt('Pending'), cnt('Approved'), cnt('Rejected')], backgroundColor: ['#f59e0b', '#10b981', '#f43f5e'] }] } });
    }

    // ----- jQuery: form events + live regex hints -----
    $(function () {
        $(document).on('submit', '#login-form', doLogin).on('submit', '#register-form', doRegister);
        $('#identity-dob').on('change', updateIdentityAge);
        const rules = [
            ['#reg-name', () => RX.name.test(clean($('#reg-name').val())), 'Letters only, 2\u201330 characters.'],
            ['#reg-user', () => RX.user.test(clean($('#reg-user').val()).toLowerCase()), '4\u201320 characters: letters, numbers, underscore.'],
            ['#reg-pass', () => RX.pass.test($('#reg-pass').val()), '6+ characters with a letter and a number.'],
            ['#reg-pass2', () => $('#reg-pass2').val() !== '' && $('#reg-pass2').val() === $('#reg-pass').val(), 'Passwords must match.']
        ];
        rules.forEach(([sel, test, msg]) => {
            const $hint = $('<p class="text-xs font-semibold -mt-1.5 hidden"></p>').text(msg).insertAfter(sel);
            $('#register-form').on('input', sel + ',#reg-pass', function () {
                const v = $(sel).val();
                if (v === '') { $(sel).css('border-color', ''); $hint.addClass('hidden'); return; }
                const ok = test();
                $(sel).css('border-color', ok ? '#10b981' : '#f43f5e');
                $hint.toggleClass('hidden', ok).addClass('text-rose-600');
            });
        });
    });

    // ----- Boot -----
    document.head.insertAdjacentHTML('beforeend', '<style>.adm-tab{padding:.5rem 1rem;border-radius:.75rem;font-size:.875rem;font-weight:600}</style>');
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeConfirm(); });
    window.addEventListener('DOMContentLoaded', () => {
        authTab('login');
        const u = state.users.find(x => x.username === localStorage.getItem('aqua_session'));
        if (u) applyUser(u);
    });
