let allSongs = [], currentPlaylist = [], filteredList = [], playlistsNames = [], activePlaylistName = "Biblioteca Total";
let currentIndex = -1, media = null, audioCtx, analyser, source, masterGainNode, bands = {};

const dbName = "MediaProDB";
let db;
const request = indexedDB.open(dbName, 2);

request.onupgradeneeded = (e) => {
    db = e.target.result;
    if (!db.objectStoreNames.contains("songs")) db.createObjectStore("songs", { keyPath: "id", autoIncrement: true });
    if (!db.objectStoreNames.contains("collections")) db.createObjectStore("collections", { keyPath: "name" });
};

request.onsuccess = (e) => {
    db = e.target.result;
    loadAllData();
    loadEQSettings();
};

function loadAllData() {
    const tx = db.transaction(["songs", "collections"], "readonly");
    tx.objectStore("songs").getAll().onsuccess = (e) => {
        allSongs = e.target.result;
        tx.objectStore("collections").getAll().onsuccess = (ev) => {
            playlistsNames = ev.target.result;
            renderPlaylistNav();
            switchPlaylist(activePlaylistName);
        };
    };
}

// BÚSQUEDA
function filterSongs() {
    const term = document.getElementById('searchInput').value.toLowerCase();
    filteredList = currentPlaylist.filter(s => s.name.toLowerCase().includes(term));
    renderSongs();
}

// TECLADO
window.addEventListener('keydown', (e) => {
    if (!media || e.target.tagName === 'INPUT') return;
    if (e.code === "Space") { e.preventDefault(); togglePlay(); }
    if (e.code === "ArrowRight") media.currentTime += 10;
    if (e.code === "ArrowLeft") media.currentTime -= 10;
    if (e.code === "KeyF") toggleFullscreen();
});

function toggleFullscreen() {
    const box = document.getElementById('videoBox');
    if (!document.fullscreenElement) box.requestFullscreen?.() || box.webkitRequestFullscreen?.();
    else document.exitFullscreen?.();
}

// PLAYLISTS
function createNewPlaylist() {
    const name = prompt("Nombre de la nueva lista:");
    if (!name || name === "Biblioteca Total") return;
    const tx = db.transaction("collections", "readwrite");
    tx.objectStore("collections").add({ name: name, songIds: [] });
    tx.oncomplete = () => loadAllData();
}

function switchPlaylist(name) {
    activePlaylistName = name;
    document.getElementById('current-list-name').innerText = name;
    document.getElementById('searchInput').value = ""; // Limpiar búsqueda al cambiar lista

    if (name === "Biblioteca Total") {
        currentPlaylist = allSongs;
        filteredList = allSongs;
        renderSongs();
    } else {
        const tx = db.transaction("collections", "readonly");
        tx.objectStore("collections").get(name).onsuccess = (e) => {
            const data = e.target.result;
            currentPlaylist = allSongs.filter(s => data.songIds.includes(s.id));
            filteredList = [...currentPlaylist];
            renderSongs();
        };
    }
    renderPlaylistNav();
}

function addToPlaylist(songId) {
    const pName = prompt("¿A qué lista quieres añadirla?");
    if (!pName) return;
    const tx = db.transaction("collections", "readwrite");
    const store = tx.objectStore("collections");
    store.get(pName).onsuccess = (e) => {
        const data = e.target.result;
        if (!data) return alert("Lista no encontrada.");
        if (!data.songIds.includes(songId)) {
            data.songIds.push(songId);
            store.put(data);
            alert("¡Añadida!");
        }
    };
}

function removeSong(songId) {
    if (activePlaylistName === "Biblioteca Total") {
        if (!confirm("¿Eliminar de la biblioteca permanente?")) return;
        const tx = db.transaction(["songs", "collections"], "readwrite");
        tx.objectStore("songs").delete(songId);
        tx.objectStore("collections").openCursor().onsuccess = (e) => {
            const cursor = e.target.result;
            if (cursor) {
                const data = cursor.value;
                data.songIds = data.songIds.filter(id => id !== songId);
                cursor.update(data);
                cursor.continue();
            }
        };
        tx.oncomplete = () => loadAllData();
    } else {
        const tx = db.transaction("collections", "readwrite");
        const store = tx.objectStore("collections");
        store.get(activePlaylistName).onsuccess = (e) => {
            const data = e.target.result;
            data.songIds = data.songIds.filter(id => id !== songId);
            store.put(data);
            loadAllData();
        };
    }
}

// RENDER
function renderPlaylistNav() {
    const nav = document.getElementById('playlists-nav');
    let html = `<div class="pl-link ${activePlaylistName === 'Biblioteca Total' ? 'active' : ''}" onclick="switchPlaylist('Biblioteca Total')">📁 Biblioteca Total</div>`;
    playlistsNames.forEach(p => {
        html += `<div class="pl-link ${activePlaylistName === p.name ? 'active' : ''}" onclick="switchPlaylist('${p.name}')">🎶 ${p.name}</div>`;
    });
    nav.innerHTML = html;
}

function renderSongs() {
    const listDiv = document.getElementById('list');
    listDiv.innerHTML = filteredList.map((t) => {
        // Encontrar el índice real en currentPlaylist para que la reproducción funcione
        const realIndex = currentPlaylist.findIndex(s => s.id === t.id);
        return `
        <div class="item ${realIndex === currentIndex ? 'active' : ''}" onclick="play(${realIndex})">
            <span>${t.name}</span>
            <div class="actions">
                <button class="btn-action btn-plus" onclick="event.stopPropagation(); addToPlaylist(${t.id})">+</button>
                <button class="btn-action btn-minus" onclick="event.stopPropagation(); removeSong(${t.id})">-</button>
            </div>
        </div>
    `}).join('');
}

// REPRODUCCIÓN
function play(index) {
    if (index < 0 || index >= currentPlaylist.length) return;
    currentIndex = index;
    const track = currentPlaylist[index];
    renderSongs();
    const box = document.getElementById('videoBox');
    Array.from(box.children).forEach(c => c.id !== 'visualizer' && c.remove());
    media = document.createElement(track.type.includes('video') ? 'video' : 'audio');
    media.src = URL.createObjectURL(track.blob);
    box.appendChild(media);
    setupAudioNodes(media);
    media.onended = () => next();
    media.play();
    document.getElementById('track-title').innerText = track.name;
    document.getElementById('footer-title').innerText = track.name;
    updatePlayIcon(true);
    media.ontimeupdate = updateProgress;
}

function next() { (currentIndex < currentPlaylist.length - 1) ? play(currentIndex + 1) : play(0); }
function prev() { if (currentIndex > 0) play(currentIndex - 1); }

function setupAudioNodes(m) {
    if (!audioCtx) audioCtx = new AudioContext();
    if (source) source.disconnect();
    source = audioCtx.createMediaElementSource(m);
    let last = source;
    [60, 300, 1000, 3000, 12000].forEach(f => {
        const filter = audioCtx.createBiquadFilter();
        filter.type = "peaking"; filter.frequency.value = f;
        filter.gain.value = document.querySelector(`.eq-band[data-freq="${f}"]`).value;
        last.connect(filter); last = filter; bands[f] = filter;
    });
    masterGainNode = audioCtx.createGain();
    masterGainNode.gain.value = document.getElementById('masterGain').value;
    last.connect(masterGainNode);
    analyser = audioCtx.createAnalyser(); analyser.fftSize = 256;
    masterGainNode.connect(analyser); analyser.connect(audioCtx.destination);
    startVis();
}

function startVis() {
    const canvas = document.getElementById('visualizer'), ctx = canvas.getContext('2d');
    const buffer = analyser.frequencyBinCount, data = new Uint8Array(buffer);
    function draw() {
        requestAnimationFrame(draw);
        analyser.getByteFrequencyData(data);
        canvas.width = canvas.offsetWidth; canvas.height = canvas.offsetHeight;
        const bw = (canvas.width / buffer) * 2.5;
        for (let i = 0; i < buffer; i++) {
            ctx.fillStyle = `rgb(59, 130, ${data[i] + 100})`;
            ctx.fillRect(i * bw, canvas.height - data[i] * 0.8, bw - 1, data[i] * 0.8);
        }
    }
    draw();
}

function updateProgress() {
    const p = (media.currentTime / media.duration) * 100 || 0;
    document.getElementById('progressBar').value = p;
    document.getElementById('currentTime').innerText = formatTime(media.currentTime);
    document.getElementById('totalTime').innerText = formatTime(media.duration);
}

function formatTime(s) { if(isNaN(s)) return "0:00"; const m=Math.floor(s/60), sc=Math.floor(s%60); return `${m}:${sc<10?'0':''}${sc}`; }
function togglePlay() { if(media) media.paused ? media.play() : media.pause(); updatePlayIcon(!media.paused); }
function updatePlayIcon(p) { document.getElementById('btnPlay').innerHTML = p ? '<i class="fa-solid fa-pause"></i>' : '<i class="fa-solid fa-play"></i>'; }
function toggleEQ() { document.getElementById('eq-panel').classList.toggle('active'); }

function loadEQSettings() {
    const s = JSON.parse(localStorage.getItem('mediaPro_EQ'));
    if(s) {
        document.getElementById('masterGain').value = s.master;
        [60,300,1000,3000,12000].forEach(f => {
            const el = document.querySelector(`.eq-band[data-freq="${f}"]`);
            if(el) el.value = s[`b${f}`];
        });
    }
}

function saveEQSettings() {
    const s = { master: document.getElementById('masterGain').value };
    [60,300,1000,3000,12000].forEach(f => s[`b${f}`] = document.querySelector(`.eq-band[data-freq="${f}"]`).value);
    localStorage.setItem('mediaPro_EQ', JSON.stringify(s));
}

function handleFiles(e) {
    const files = Array.from(e.target.files);
    const tx = db.transaction("songs", "readwrite");
    files.forEach(f => tx.objectStore("songs").add({ name: f.name, type: f.type, blob: f }));
    tx.oncomplete = () => loadAllData();
}

function clearDatabase() { if(confirm("¿Borrar todo?")) { indexedDB.deleteDatabase(dbName); location.reload(); } }

document.getElementById('volumeBar').oninput = (e) => { if(media) media.volume = e.target.value; };
document.getElementById('progressBar').oninput = (e) => { if(media) media.currentTime = (e.target.value/100)*media.duration; };
document.getElementById('masterGain').oninput = (e) => { if(masterGainNode) masterGainNode.gain.value = e.target.value; saveEQSettings(); };
document.querySelectorAll('.eq-band').forEach(s => s.oninput = (e) => { 
    if(bands[e.target.dataset.freq]) bands[e.target.dataset.freq].gain.value = e.target.value; 
    saveEQSettings(); 
});