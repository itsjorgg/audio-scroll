
// Audio Scroll Modulator- cambiar la velocidad y efectos de una pista de audio con el scroll del mouse
// Render web
// Jorge Albarrán

import * as THREE from 'three';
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

// Elementos
const playPauseBtn = document.getElementById('playPauseBtn');
const restartBtn = document.getElementById('restartBtn');
const resetBtn = document.getElementById('resetBtn');
const audioUpload = document.getElementById('audioUpload');
const panels = document.querySelectorAll('.panel');
const statusText = document.getElementById('statusText');
const valueText = document.getElementById('valueText');
const canvas = document.getElementById('oscilloscope');

// 1-  Configuración de las escena 

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 0, 5);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

// Shaders Liquid Light
const shaderUniforms = {
    uTime: { value: 0 },
    uBass: { value: 0.1 },
    uMid: { value: 0.1 },
    uPan: { value: 0.0 },
    uEcho: { value: 0.0 },
    uReverb: { value: 0.0 },
    uWah: { value: 0.0 },
    uTremolo: { value: 0.0 },
    uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) }
};

// Plano de fondo con Shader GLSL de pigmentos líquidos
const bgGeometry = new THREE.PlaneGeometry(1, 1);
const bgMaterial = new THREE.ShaderMaterial({
    uniforms: shaderUniforms,
    depthWrite: false,
    vertexShader: `
        varying vec2 vUv;
        void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
    `,
    fragmentShader: `
        uniform float uTime;
        uniform float uBass;
        uniform float uMid;
        uniform float uPan;
        uniform float uEcho;
        uniform float uReverb;
        uniform float uWah;
        uniform float uTremolo;
        uniform vec2 uResolution;
        varying vec2 vUv;

        void main() {
            vec2 uv = vUv * 2.0 - 1.0;
            uv.x *= uResolution.x / uResolution.y;
            uv.x -= uPan * 0.45;

            vec2 p = uv * (1.55 - uReverb * 0.35);
            float t = uTime * 0.35;

            for (int i = 1; i < 5; i++) {
                float fi = float(i);
                p.x += (0.35 / fi) * sin(fi * 2.4 * p.y + t + uEcho * 2.2) + cos(t * 0.4 + fi);
                p.y += (0.35 / fi) * cos(fi * 2.2 * p.x + t * 0.9) + sin(t * 0.3 + fi);
            }

            float wave1 = sin(p.x * 2.5 + p.y * 1.8 + t + uWah * 3.14159);
            float wave2 = cos(p.y * 2.8 - p.x * 2.1 - t * 0.8 + uBass * 2.2);
            float pattern = smoothstep(-0.8, 0.9, wave1 * wave2 + uBass * 0.45);

            vec3 deepBg  = vec3(0.024, 0.016, 0.039);
            vec3 magenta = vec3(1.0, 0.165, 0.522);
            vec3 cyan    = vec3(0.0, 0.898, 1.0);
            vec3 amber   = vec3(1.0, 0.620, 0.0);

            vec3 col = mix(deepBg, magenta, smoothstep(0.15, 0.75, wave1 * 0.5 + 0.5));
            col = mix(col, cyan, smoothstep(0.25, 0.85, wave2 * 0.5 + 0.5) * (0.65 + uMid * 0.5));
            col = mix(col, amber, pow(max(0.0, pattern), 2.2) * (0.55 + uBass * 0.65));

            float dist = length(vUv - 0.5);
            col *= smoothstep(0.98, 0.18, dist);
            col *= (0.78 + uBass * 0.35 - uTremolo * 0.18);

            gl_FragColor = vec4(col, 1.0);
        }
    `
});

const bgMesh = new THREE.Mesh(bgGeometry, bgMaterial);
bgMesh.position.z = -4;
scene.add(bgMesh);

// Membrana al centro
const membraneGroup = new THREE.Group();
membraneGroup.position.set(0, 0, 0);
scene.add(membraneGroup);

// Núcleo translúcido 
const coreGeometry = new THREE.CircleGeometry(1, 128);
const coreMaterial = new THREE.ShaderMaterial({
    uniforms: {
        uTime: shaderUniforms.uTime,
        uBass: shaderUniforms.uBass,
        uMid: shaderUniforms.uMid
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
        varying vec2 vUv;
        void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
    `,
    fragmentShader: `
        uniform float uTime;
        uniform float uBass;
        uniform float uMid;
        varying vec2 vUv;

        void main() {
            vec2 centered = (vUv - 0.5) * 2.0;
            float r = length(centered);
            float angle = atan(centered.y, centered.x);

            float ripple = sin(angle * 6.0 + uTime * 2.0) * 0.04 * (0.4 + uMid * 2.0);
            float rim = smoothstep(0.55, 0.96 + ripple, r) * smoothstep(1.02, 0.92, r);
            float innerGlow = (1.0 - smoothstep(0.0, 0.95, r)) * (0.06 + uBass * 0.18);

            vec3 tint = mix(vec3(0.0, 0.9, 1.0), vec3(1.0, 0.25, 0.6), sin(angle + uTime * 0.8) * 0.5 + 0.5);
            float alpha = rim * (0.38 + uMid * 0.45) + innerGlow;

            gl_FragColor = vec4(tint, alpha);
        }
    `
});

const membraneCore = new THREE.Mesh(coreGeometry, coreMaterial);
membraneGroup.add(membraneCore);

// Contorno exterior de onda 
const ringSegments = 256;
const outerRingGeometry = new THREE.BufferGeometry();
const outerPositions = new Float32Array(ringSegments * 3);
outerRingGeometry.setAttribute('position', new THREE.BufferAttribute(outerPositions, 3));

const outerRingMaterial = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.48
});

const outerMembraneRing = new THREE.LineLoop(outerRingGeometry, outerRingMaterial);
membraneGroup.add(outerMembraneRing);

// Contorno interior 
const innerRingGeometry = new THREE.BufferGeometry();
const innerPositions = new Float32Array(ringSegments * 3);
innerRingGeometry.setAttribute('position', new THREE.BufferAttribute(innerPositions, 3));

const innerRingMaterial = new THREE.LineBasicMaterial({
    color: 0x00e5ff,
    transparent: true,
    opacity: 0.32
});

const innerMembraneRing = new THREE.LineLoop(innerRingGeometry, innerRingMaterial);
membraneGroup.add(innerMembraneRing);

// Ajustar escala 
function resizeScene() {
    const width = window.innerWidth;
    const height = window.innerHeight;

    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    shaderUniforms.uResolution.value.set(width, height);

    const distance = camera.position.z - bgMesh.position.z;
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const planeHeight = 2 * Math.tan(vFov / 2) * distance;
    const planeWidth = planeHeight * camera.aspect;
    bgMesh.scale.set(planeWidth, planeHeight, 1);
}

window.addEventListener('resize', resizeScene);
resizeScene();

// 2- Iniciar Audio

function initAudio() {
    if (audioCtx) return;
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();

    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.85;
    gainNode = audioCtx.createGain();

    wahFilter = audioCtx.createBiquadFilter();
    wahFilter.type = 'peaking';
    wahFilter.frequency.value = params.wah;
    wahFilter.Q.value = 1.4;
    wahFilter.gain.value = params.wahGain;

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

    pannerNode = audioCtx.createStereoPanner();
    pannerNode.pan.value = params.pan;

    echoDelay = audioCtx.createDelay(5.0);
    echoDelay.delayTime.value = 0.38;
    echoFeedback = audioCtx.createGain();
    echoFeedback.gain.value = 0.42;
    echoWet = audioCtx.createGain();
    echoWet.gain.value = params.echo;

    reverbNode = audioCtx.createConvolver();
    reverbNode.buffer = createReverbBuffer(audioCtx);
    reverbWet = audioCtx.createGain();
    reverbWet.gain.value = params.reverb;

    wahFilter.connect(tremoloGain);
    tremoloGain.connect(pannerNode);
    pannerNode.connect(gainNode);
    gainNode.connect(analyser);
    analyser.connect(audioCtx.destination);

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

// 3- PLAY / PAUSA 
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

// 4- Reiniciar pista o generador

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

// 5- Restaurar valores originales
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

// 6- Selección de módulo activo 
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

// 7- Control de parámetros con scroll del mouse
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

// 8- Animación de la escena y visualización de la membrana
const clock = new THREE.Clock();

function animate() {
    requestAnimationFrame(animate);

    const delta = clock.getDelta();
    let bassEnergy = 0.08;
    let midEnergy = 0.08;
    let waveData = null;

    if (analyser && isSourceActive && audioCtx && audioCtx.state === 'running') {
        const freqData = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(freqData);

        let bassSum = 0;
        for (let i = 0; i < 24; i++) bassSum += freqData[i];
        bassEnergy = bassSum / (24 * 255);

        let midSum = 0;
        for (let i = 24; i < 120; i++) midSum += freqData[i];
        midEnergy = midSum / (96 * 255);

        waveData = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteTimeDomainData(waveData);
    }

    const flowSpeed = (isSourceActive && audioCtx && audioCtx.state === 'running')
        ? (0.7 + bassEnergy * 2.4) * params.speed
        : 0.4;

    shaderUniforms.uTime.value += delta * flowSpeed;
    shaderUniforms.uBass.value = THREE.MathUtils.lerp(shaderUniforms.uBass.value, bassEnergy, 0.15);
    shaderUniforms.uMid.value = THREE.MathUtils.lerp(shaderUniforms.uMid.value, midEnergy, 0.15);
    shaderUniforms.uPan.value = THREE.MathUtils.lerp(shaderUniforms.uPan.value, params.pan, 0.1);
    shaderUniforms.uEcho.value = THREE.MathUtils.lerp(shaderUniforms.uEcho.value, params.echo, 0.1);
    shaderUniforms.uReverb.value = THREE.MathUtils.lerp(shaderUniforms.uReverb.value, params.reverb, 0.1);
    shaderUniforms.uWah.value = params.wahGain === 0 ? 0 : (params.wah / 5000);
    shaderUniforms.uTremolo.value = params.tremolo;

    // Actualizar geometría de la membrana en el centro (0, 0, 0)
    const outerArr = outerRingGeometry.attributes.position.array;
    const innerArr = innerRingGeometry.attributes.position.array;
    const baseRadius = 1.48 + shaderUniforms.uBass.value * 0.62;

    membraneCore.scale.set(baseRadius, baseRadius, 1);

    for (let i = 0; i < ringSegments; i++) {
        const angle = (i / ringSegments) * Math.PI * 2;
        let sample = 0;

        if (waveData) {
            const idx = Math.floor((i / ringSegments) * waveData.length);
            sample = ((waveData[idx] - 128) / 128.0) * 0.65;
        } else {
            sample = Math.sin(angle * 5 + shaderUniforms.uTime.value * 1.4) * 0.045;
        }

        const rOuter = baseRadius + sample;
        outerArr[i * 3] = Math.cos(angle) * rOuter;
        outerArr[i * 3 + 1] = Math.sin(angle) * rOuter;
        outerArr[i * 3 + 2] = Math.sin(angle * 3 + shaderUniforms.uTime.value) * 0.18;

        const rInner = (baseRadius * 0.72) - sample * 0.55;
        innerArr[i * 3] = Math.cos(angle) * rInner;
        innerArr[i * 3 + 1] = Math.sin(angle) * rInner;
        innerArr[i * 3 + 2] = Math.cos(angle * 4 - shaderUniforms.uTime.value) * 0.15;
    }

    outerRingGeometry.attributes.position.needsUpdate = true;
    innerRingGeometry.attributes.position.needsUpdate = true;

    membraneGroup.position.set(0, 0, 0);
    membraneGroup.rotation.z += delta * 0.14 * params.speed;
    outerRingMaterial.opacity = 0.28 + shaderUniforms.uMid.value * 0.55;
    innerRingMaterial.opacity = 0.20 + shaderUniforms.uBass.value * 0.45;

    renderer.render(scene, camera);
}

// 9- Iniciar animación
animate();