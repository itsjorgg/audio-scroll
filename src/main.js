
// Audio Scroll Modulator- cambiar la velocidad y efectos de una pista de audio con el scroll del mouse
// Render web
// Jorge Albarrán



import './style.css';

// Variables 
let audioCtx, source, analyser;
let currentBuffer = null;
let isSourceActive = false;
let activeEffect = null;

let gainNode, pannerNode, echoDelay, echoFeedback, echoWet, reverbNode, reverbWet, wahFilter, tremoloOsc, tremoloGain, tremoloDepth;

const defaultParams = {
    speed: 1.0,
    pan: 0.0,
    echo: 0.0,
    reverb: 0.0,
    wah: 1000,
    wahGain: 0,
    tremolo: 0.0
};

let params = { ...defaultParams };

// ELEMENTOS 
const playPauseBtn = document.getElementById('playPauseBtn');
const restartBtn = document.getElementById('restartBtn');
const resetBtn = document.getElementById('resetBtn');
const audioUpload = document.getElementById('audioUpload');
const panels = document.querySelectorAll('.panel');
const statusText = document.getElementById('statusText');
const valueText = document.getElementById('valueText');
const canvas = document.getElementById('oscilloscope');
const canvasCtx = canvas.getContext('2d');

// CONFIGURACIÓN DE FLUIDOS 
const blobs = [
    { color: [255, 42, 133], radius: 0.34, speedX: 0.0007, speedY: 0.0005, phase: 0.0 },   // Magenta ácido
    { color: [0, 229, 255],  radius: 0.38, speedX: -0.0005, speedY: 0.0008, phase: 1.4 },  // Cian eléctrico
    { color: [255, 158, 0],  radius: 0.30, speedX: 0.0006, speedY: -0.0006, phase: 2.8 },  // Ámbar cálido
    { color: [138, 43, 226], radius: 0.42, speedX: -0.0004, speedY: -0.0005, phase: 4.1 }, // Violeta profundo
    { color: [255, 0, 110],  radius: 0.28, speedX: 0.0009, speedY: 0.0004, phase: 5.2 },   // Carmesí neón
    { color: [0, 245, 212],  radius: 0.32, speedX: -0.0008, speedY: 0.0003, phase: 3.5 }   // Turquesa
];

let fluidTime = 0;

// 1. Incializar audio
function initAudio() {
    if (audioCtx) return;
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();

    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.85;
    gainNode = audioCtx.createGain();

    // 1. Wah-Wah 
    wahFilter = audioCtx.createBiquadFilter();
    wahFilter.type = 'peaking';
    wahFilter.frequency.value = params.wah;
    wahFilter.Q.value = 1.4;
    wahFilter.gain.value = params.wahGain;

    // 2. Tremolo 
    tremoloGain = audioCtx.createGain();
    tremoloGain.gain.value = 1;
    tremoloOsc = audioCtx.createOscillator();
    tremoloOsc.type = 'sine';
    tremoloOsc.frequency.value = 5.5;
    tremoloDepth = audioCtx.createGain();
    tremoloDepth.gain.value = params.tremolo;
    tremoloOsc.connect(tremoloDepth);
    tremoloDepth.connect(tremoloGain.gain);
    tremoloOsc.start();

    // 3. Paneo 3D
    pannerNode = audioCtx.createStereoPanner();
    pannerNode.pan.value = params.pan;

    // 4. Eco
    echoDelay = audioCtx.createDelay(5.0);
    echoDelay.delayTime.value = 0.38;
    echoFeedback = audioCtx.createGain();
    echoFeedback.gain.value = 0.42;
    echoWet = audioCtx.createGain();
    echoWet.gain.value = params.echo;

    // 5. Reverb
    reverbNode = audioCtx.createConvolver();
    reverbNode.buffer = createReverbBuffer(audioCtx);
    reverbWet = audioCtx.createGain();
    reverbWet.gain.value = params.reverb;

    // Ruteo principal
    wahFilter.connect(tremoloGain);
    tremoloGain.connect(pannerNode);
    pannerNode.connect(gainNode);
    gainNode.connect(analyser);
    analyser.connect(audioCtx.destination);

    // Envíos paralelos
    tremoloGain.connect(echoDelay);
    echoDelay.connect(echoFeedback);
    echoFeedback.connect(echoDelay);
    echoDelay.connect(echoWet);
    echoWet.connect(pannerNode);

    tremoloGain.connect(reverbNode);
    reverbNode.connect(reverbWet);
    reverbWet.connect(pannerNode);
}

function createReverbBuffer(ctx) {
    const length = ctx.sampleRate * 2.6;
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let i = 0; i < 2; i++) {
        const channel = impulse.getChannelData(i);
        for (let j = 0; j < length; j++) {
            channel[j] = (Math.random() * 2 - 1) * Math.pow(1 - j / length, 3);
        }
    }
    return impulse;
}

// 2. PLAY / PAUSA 
playPauseBtn.addEventListener('click', async () => {
    if (!audioCtx) initAudio();

    if (!isSourceActive) {
        if (audioCtx.state === 'suspended') await audioCtx.resume();
        const file = audioUpload.files[0];

        if (file) {
            if (!currentBuffer) {
                const reader = new FileReader();
                reader.onload = async (e) => {
                    currentBuffer = await audioCtx.decodeAudioData(e.target.result);
                    startBufferPlayback(currentBuffer);
                };
                reader.readAsArrayBuffer(file);
            } else {
                startBufferPlayback(currentBuffer);
            }
        } else {
            startOscillatorPlayback();
        }
        return;
    }

    if (audioCtx.state === 'running') {
        await audioCtx.suspend();
        playPauseBtn.innerText = 'Reanudar';
        statusText.innerText = 'ESTADO // Audio en pausa';
    } else if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
        playPauseBtn.innerText = 'Pausar';
        statusText.innerText = 'ESTADO // Reproduciendo';
    }
});

// 3. Reiniciar pista desde cero
restartBtn.addEventListener('click', async () => {
    if (!isSourceActive) return;

    if (audioCtx.state === 'suspended') await audioCtx.resume();

    if (audioUpload.files[0] && currentBuffer) {
        if (source) source.stop();
        startBufferPlayback(currentBuffer);
        statusText.innerText = 'ESTADO // Pista reiniciada desde 0:00';
    } else {
        source.frequency.value = 110;
        params.speed = 1.0;
        updatePanelLevels();
        updateValueDisplay();
        statusText.innerText = 'ESTADO // Generador reiniciado';
    }

    playPauseBtn.innerText = 'Pausar';
});

function startBufferPlayback(buffer) {
    if (source) {
        try { source.disconnect(); } catch (e) {}
    }
    source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = params.speed;
    source.connect(wahFilter);
    source.loop = true;
    source.start(0);
    isSourceActive = true;
    playPauseBtn.innerText = 'Pausar';
    statusText.innerText = 'ESTADO // Reproduciendo pista original';
}

function startOscillatorPlayback() {
    if (source) {
        try { source.disconnect(); } catch (e) {}
    }
    source = audioCtx.createOscillator();
    source.type = 'sawtooth';
    source.frequency.value = 110;
    source.connect(wahFilter);
    source.start();
    isSourceActive = true;
    playPauseBtn.innerText = 'Pausar';
    statusText.innerText = 'ESTADO // Generador sintético activo';
}

audioUpload.addEventListener('change', (e) => {
    currentBuffer = null;
    if (isSourceActive && source) {
        source.stop();
        isSourceActive = false;
    }
    const fileName = e.target.files[0] ? e.target.files[0].name : 'Archivo cargado';
    playPauseBtn.innerText = 'Iniciar';
    statusText.innerText = `ESTADO // Listo: ${fileName}`;
});

// 4. Resetear valores a los parámetros originales
resetBtn.addEventListener('click', () => {
    params = { ...defaultParams };
    activeEffect = null;

    if (audioCtx) {
        if (source && source.playbackRate) source.playbackRate.value = params.speed;
        if (source && source.frequency && !currentBuffer) source.frequency.value = 110;
        if (pannerNode) pannerNode.pan.value = params.pan;
        if (echoWet) echoWet.gain.value = params.echo;
        if (reverbWet) reverbWet.gain.value = params.reverb;
        if (wahFilter) {
            wahFilter.frequency.value = params.wah;
            wahFilter.gain.value = params.wahGain;
        }
        if (tremoloDepth) tremoloDepth.gain.value = 0;
        if (tremoloGain) tremoloGain.gain.setTargetAtTime(1, audioCtx.currentTime, 0.08);
    }

    panels.forEach(p => {
        p.classList.remove('active');
        p.style.setProperty('--level', '0%');
    });
    statusText.innerText = 'ESTADO // Valores restaurados al original';
    valueText.innerText = 'PARÁMETRO // --';
});

// 5. Selección de módulo activo
panels.forEach(panel => {
    panel.addEventListener('click', () => {
        panels.forEach(p => p.classList.remove('active'));
        panel.classList.add('active');
        activeEffect = panel.dataset.effect;
        const label = panel.querySelector('.panel-title').innerText;
        statusText.innerText = `MÓDULO ACTIVO // ${label} (Desliza scroll)`;
        updateValueDisplay();
    });
});

// 6. Control de parámetros con scroll
window.addEventListener('wheel', (e) => {
    if (!activeEffect || !isSourceActive) return;

    const delta = e.deltaY > 0 ? -1 : 1;

    switch (activeEffect) {
        case 'speed':
            if (source.playbackRate) {
                params.speed = Math.max(0.1, Math.min(3.0, params.speed + (delta * 0.05)));
                source.playbackRate.value = params.speed;
            } else {
                const nextFreq = Math.max(50, Math.min(1000, source.frequency.value + (delta * 10)));
                source.frequency.value = nextFreq;
                params.speed = nextFreq / 110;
            }
            break;

        case 'pan':
            params.pan = Math.max(-1.0, Math.min(1.0, params.pan + (delta * 0.1)));
            pannerNode.pan.value = params.pan;
            break;

        case 'echo':
            params.echo = Math.max(0.0, Math.min(1.0, params.echo + (delta * 0.05)));
            echoWet.gain.value = params.echo;
            break;

        case 'reverb':
            params.reverb = Math.max(0.0, Math.min(1.0, params.reverb + (delta * 0.05)));
            reverbWet.gain.value = params.reverb;
            break;

        case 'wah':
            if (wahFilter.gain.value === 0) wahFilter.gain.value = 22;
            params.wahGain = 22;
            params.wah = Math.max(100, Math.min(5000, params.wah + (delta * 120)));
            wahFilter.frequency.value = params.wah;
            break;

        case 'tremolo':
            params.tremolo = Math.max(0.0, Math.min(1.0, params.tremolo + (delta * 0.05)));
            const depth = params.tremolo * 0.5;
            tremoloDepth.gain.setTargetAtTime(depth, audioCtx.currentTime, 0.08);
            tremoloGain.gain.setTargetAtTime(1 - depth, audioCtx.currentTime, 0.08);
            break;
    }

    updatePanelLevels();
    updateValueDisplay();
});

function updatePanelLevels() {
    panels.forEach(panel => {
        const eff = panel.dataset.effect;
        let pct = 0;
        if (eff === 'speed') pct = ((params.speed - 0.1) / 2.9) * 100;
        if (eff === 'pan') pct = ((params.pan + 1) / 2) * 100;
        if (eff === 'echo') pct = params.echo * 100;
        if (eff === 'reverb') pct = params.reverb * 100;
        if (eff === 'wah') pct = params.wahGain === 0 ? 0 : ((params.wah - 100) / 4900) * 100;
        if (eff === 'tremolo') pct = params.tremolo * 100;

        panel.style.setProperty('--level', `${Math.max(0, Math.min(100, pct))}%`);
    });
}

function updateValueDisplay() {
    let valStr = '';
    if (activeEffect === 'speed') valStr = params.speed.toFixed(2) + 'x';
    if (activeEffect === 'pan') valStr = (params.pan > 0.02 ? 'DER ' : params.pan < -0.02 ? 'IZQ ' : 'CENTRO ') + Math.abs(params.pan).toFixed(2);
    if (activeEffect === 'echo') valStr = (params.echo * 100).toFixed(0) + '%';
    if (activeEffect === 'reverb') valStr = (params.reverb * 100).toFixed(0) + '%';
    if (activeEffect === 'wah') valStr = params.wahGain === 0 ? 'BYPASS' : params.wah.toFixed(0) + ' Hz';
    if (activeEffect === 'tremolo') valStr = (params.tremolo * 100).toFixed(0) + '%';

    valueText.innerText = `PARÁMETRO // ${valStr}`;
}

// 7. Renderizado 
function renderLiquidLight() {
    requestAnimationFrame(renderLiquidLight);

    const width = window.innerWidth;
    const height = window.innerHeight;
    if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
    }

    // Obtener audio en tiempo real
    let bassEnergy = 0.15;
    let midEnergy = 0.1;
    let waveData = null;

    if (analyser && isSourceActive && audioCtx && audioCtx.state === 'running') {
        const freqData = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(freqData);

        let bassSum = 0;
        for (let i = 0; i < 24; i++) bassSum += freqData[i];
        bassEnergy = (bassSum / (24 * 255));

        let midSum = 0;
        for (let i = 24; i < 120; i++) midSum += freqData[i];
        midEnergy = (midSum / (96 * 255));

        waveData = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteTimeDomainData(waveData);
    }

    //  Reverb y Eco alargan la persistencia del pigmento
    const trailAlpha = Math.max(0.05, 0.16 - (params.reverb * 0.06) - (params.echo * 0.04));
    canvasCtx.globalCompositeOperation = 'source-over';
    canvasCtx.fillStyle = `rgba(6, 4, 10, ${trailAlpha})`;
    canvasCtx.fillRect(0, 0, width, height);

    // Velocidad del fluido modulada por el audio y el control Speed
    const speedFactor = isSourceActive && audioCtx.state === 'running'
        ? (0.6 + bassEnergy * 2.2) * params.speed
        : 0.35;
    fluidTime += 16 * speedFactor;

    // Desplazamiento horizontal según Paneo 3D
    const panOffsetX = params.pan * (width * 0.25);

    // simular proyección de aceites y tintes
    canvasCtx.globalCompositeOperation = 'screen';
    const minDim = Math.min(width, height);

    blobs.forEach((blob, idx) => {
        const t = fluidTime;
        const orbitX = Math.sin(t * blob.speedX + blob.phase) * (width * 0.28)
                     + Math.cos(t * blob.speedY * 1.3 + idx) * (width * 0.1);
        const orbitY = Math.cos(t * blob.speedY + blob.phase) * (height * 0.26)
                     + Math.sin(t * blob.speedX * 1.2 + idx) * (height * 0.1);

        const cx = (width * 0.5) + orbitX + panOffsetX;
        const cy = (height * 0.5) + orbitY;

        const audioExpand = 1 + (bassEnergy * 0.55) + (params.reverb * 0.25);
        const r = minDim * blob.radius * audioExpand;

        // Rotación 
        const hueShift = params.wahGain > 0 ? (params.wah / 5000) * 80 : 0;
        const [red, green, blue] = shiftColor(blob.color, hueShift);

        const gradient = canvasCtx.createRadialGradient(cx, cy, r * 0.05, cx, cy, r);
        gradient.addColorStop(0, `rgba(${red}, ${green}, ${blue}, 0.55)`);
        gradient.addColorStop(0.5, `rgba(${red}, ${green}, ${blue}, 0.22)`);
        gradient.addColorStop(1, `rgba(${red}, ${green}, ${blue}, 0)`);

        canvasCtx.fillStyle = gradient;
        canvasCtx.beginPath();
        canvasCtx.arc(cx, cy, r, 0, Math.PI * 2);
        canvasCtx.fill();
    });

    // Membrana 
    if (waveData) {
        canvasCtx.beginPath();
        canvasCtx.strokeStyle = `rgba(255, 255, 255, ${0.14 + midEnergy * 0.35})`;
        canvasCtx.lineWidth = 1.5;

        const baseRadius = minDim * (0.18 + bassEnergy * 0.12);
        const slice = (Math.PI * 2) / waveData.length;

        for (let i = 0; i < waveData.length; i += 2) {
            const v = (waveData[i] - 128) / 128.0;
            const angle = i * slice + (fluidTime * 0.0002);
            const rad = baseRadius + v * (minDim * 0.12);
            const x = (width * 0.5) + panOffsetX + Math.cos(angle) * rad;
            const y = (height * 0.5) + Math.sin(angle) * rad;

            if (i === 0) canvasCtx.moveTo(x, y);
            else canvasCtx.lineTo(x, y);
        }

        canvasCtx.closePath();
        canvasCtx.stroke();
    }
}

function shiftColor([r, g, b], deg) {
    if (!deg) return [r, g, b];
    const rad = (deg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return [
        Math.min(255, Math.max(0, Math.round(r * cos + g * sin))),
        Math.min(255, Math.max(0, Math.round(g * cos + b * sin * 0.6))),
        Math.min(255, Math.max(0, Math.round(b * cos + r * sin * 0.6)))
    ];
}

// 8. Iniciar renderizado
renderLiquidLight();