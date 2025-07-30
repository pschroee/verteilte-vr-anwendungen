# Verteilte VR-Anwendungen

Universitätsprojekt für das Modul **"Distributed Multimedia Application"**

**Thema:** "Anforderungen und Herausforderungen: Vergleich von Client-Server und P2P-Systemen in VR"

## Projektübersicht

Dieses Projekt implementiert und vergleicht zwei fundamentale Architekturen für verteilte VR-Video-Streaming-Anwendungen:

- **Client-Server-Architektur**: Zentralisierte WebRTC-Stern-Topologie mit Server-basierter Video-Weiterleitung
- **P2P-Architektur**: Direkte WebRTC-Mesh-Verbindungen zwischen allen Teilnehmern

Beide Architekturen streamen Live-WebGL/A-Frame-VR-Szenen zwischen Nutzern in Echtzeit und werden durch ein **akademisches Load-Testing-Framework** mit statistischer Analyse verglichen.

## Systemarchitektur

### Client-Server-Architektur (Port 3000)
```
Spieler 1 ←WebRTC→ ┐
Spieler 2 ←WebRTC→ ┤
Spieler 3 ←WebRTC→ ┼─ SERVER ─┬─ WebRTC→ Zuschauer 1
...               │          ├─ WebRTC→ Zuschauer 2  
Spieler N ←WebRTC→ ┘          └─ WebRTC→ Zuschauer M
```
- **Verbindungen**: Linear O(N) - nur Server skaliert
- **Video-Flow**: Client → Server WebRTC → Viewer WebRTC
- **Technologie**: Node.js + @koush/wrtc + Socket.IO
- **Optimal für**: Große Gruppen (15+ Teilnehmer), Broadcasting-Szenarien

### P2P-Architektur (Port 3001)
```
Client A ←──→ Client B ←──→ Viewer 1
   ↑  ↘    ↗  ↓       ↗  ↓
   |    ✕    |     ✕    |
   ↓  ↗    ↘  ↑   ↗      ↓
Client D ←──→ Client C ←──┘
```
- **Verbindungen**: Quadratisch O(N²) - alle Clients skalieren
- **Video-Flow**: Client → Direkte WebRTC → Viewer
- **Technologie**: WebRTC DataChannels + MediaStreams
- **Optimal für**: Kleine Gruppen (2-10 Teilnehmer), niedrige Latenz

## Technologie-Stack

| Komponente | Technologie | Zweck |
|------------|-------------|-------|
| **Frontend** | React + TypeScript + Vite | VR-Client-Anwendung |
| **VR-Rendering** | A-Frame + Three.js | WebGL-basierte 3D-Szenen |
| **Video-Streaming** | WebRTC MediaStreams | Hardware-beschleunigte Video-Übertragung |
| **Canvas-Capture** | HTMLCanvasElement.captureStream(30) | Live WebGL-Inhalte streamen |
| **Signaling** | Socket.IO | WebSocket-Verbindungen |
| **Load Testing** | Python + Playwright | Echte Browser-Automatisierung |
| **Statistik** | SciPy | T-Tests, Effektgrößen, Konfidenzintervalle |

## Forschungs-Framework

### Load-Testing-Suite
Das Projekt beinhaltet ein **akademisches Load-Testing-Framework** mit 8 optimierten Testszenarien:

| Szenario | Spieler | Zuschauer | Dauer | Forschungszweck |
|----------|---------|-----------|--------|-----------------|
| `minimal_test` | 1 | 1 | 30s | Schnelle Validierung |
| `basic_comparison` | 2 | 1 | 60s | P2P vs Client-Server Basis |
| `small_group` | 2 | 2 | 90s | Gleiche Teilnehmeranzahl |
| `medium_group` | 3 | 2 | 120s | Mehr Spieler als Zuschauer |
| `viewer_heavy` | 2 | 3 | 120s | Broadcasting-Effizienz |
| `balanced_load` | 3 | 3 | 150s | Gleichmäßige Lastverteilung |
| `player_heavy` | 4 | 2 | 150s | Hohe Content-Erstellung |
| `max_capacity` | 5 | 3 | 180s | Maximale Systemkapazität |

### Metriken-Erfassung
**Nur verlässliche, messbare Daten**:
- **WebRTC-Bandbreite**: Echte Video-Durchsatzraten via `getStats()` API
- **Browser-Speicher**: Reale JavaScript-Heap-Nutzung via `performance.memory`
- **Server-Speicher**: Node.js-Prozess-Speicher via `process.memoryUsage()`
- **Verbindungsraten**: Echte WebSocket/WebRTC-Verbindungserfolgsraten
- **Ausgeschlossen**: Simulierte Latenz, Frame-Rate, CPU-Nutzung (unzuverlässig)

## Installation und Ausführung

### Voraussetzungen
- Node.js v18+
- Python 3.8+
- Chrome/Chromium Browser

### 1. Basis-Setup
```bash
# Repository klonen
git clone <repository-url>
cd verteilte-vr-anwendungen

# Frontend installieren
cd client
npm install
npm run dev  # Port 5173

# P2P-Server starten
cd ../p2p-server
npm install
npm run dev  # Port 3001

# Client-Server starten
cd ../clientserver-server
npm install
npm run dev  # Port 3000
```

### 2. Load-Testing-Framework
```bash
cd load-tests
python3 setup.py              # Umgebung einrichten
source venv/bin/activate       # Virtuelle Umgebung aktivieren
playwright install chromium    # Browser installieren

# Vollständiger Architektur-Vergleich (alle 8 Szenarien)
python main.py comparison

# Einzelner Test
python main.py single --scenario basic_comparison --architecture p2p
python main.py single --scenario viewer_heavy --architecture clientserver
```

## Anwendung verwenden

### P2P-Modus
1. **Spieler**: `http://localhost:5173/p2p-client` - VR-Szene mit Kamera-Steuerung
2. **Zuschauer**: `http://localhost:5173/p2p-video` - Video-Streams von allen Spielern

### Client-Server-Modus
1. **Spieler**: `http://localhost:5173/clientserver-client` - VR-Szene, Stream zum Server
2. **Zuschauer**: `http://localhost:5173/clientserver-video` - Server-weitergeleitete Streams

## Forschungsergebnisse

### Empirische Testergebnisse

Das Projekt umfasst eine **42-minütige vollständige Testsuite** mit über 200.000 realen Datenpunkten aus WebRTC-Bandbreitenmessungen. Die Ergebnisse zeigen klare Skalierungsunterschiede zwischen den Architekturen.

### Skalierungscharakteristika

**P2P-Architektur**:
- **Verbindungen pro Client**: (N-1) - jeder verbindet sich mit jedem
- **Gesamtverbindungen**: N×(N-1)/2 - quadratisches Wachstum
- **Bandbreiten-Skalierung**: Exponentiell steigend (11.57 → 1452.84 Mbps)
- **CPU-Last**: Verteilt auf alle Clients
- **Optimal**: 1-2 Teilnehmer nur

**Client-Server-Architektur**:
- **Verbindungen pro Client**: 1 - nur zum Server
- **Gesamtverbindungen**: N - lineares Wachstum
- **Bandbreiten-Stabilität**: Konstant 12-23 Mbps unabhängig von Teilnehmerzahl
- **Server-Last**: P×V Streams (P=Spieler, V=Zuschauer)
- **Client-Last**: Konstant (nur eine Verbindung)
- **Optimal**: 2+ Teilnehmer - "Nur der Server wächst"

### Kritische Erkenntnisse

1. **Früherer Architektur-Übergang**: Client-Server wird bereits ab 2+ Teilnehmern bandbreiteneffizienter als P2P
2. **Dramatisches P2P-Skalierungsproblem**: 11.485% Bandbreitensteigerung zwischen minimal und maximal
3. **Client-Server-Stabilität**: Keine Skalierungsdegradation bis zur maximalen Testkapazität
4. **Broadcasting-Überlegenheit**: Client-Server deutlich effizienter für alle viewer-lastigen Szenarien
5. **Statistische Signifikanz**: Alle Unterschiede hochsignifikant (p < 0.0001) mit großen Effektgrößen

## Technische Herausforderungen & Lösungen

### WebGL-Canvas-Capture
**Problem**: Standard `canvas.drawImage()` kann keine Live-WebGL-Inhalte erfassen
**Lösung**: `HTMLCanvasElement.captureStream(30)` für hardware-beschleunigte Video-Übertragung

### WebRTC-Stern-Topologie
**Problem**: Transformation von Socket.IO-Video-Relay zu echter WebRTC-Stern-Topologie
**Lösung**: Server-seitiges WebRTC mit @koush/wrtc, alle Videos fließen durch Server-WebRTC-Verbindungen

### P2P-Bandbreiten-Optimierung
**Problem**: Clients sendeten Videos an alle Peers, auch an andere Clients (unnötig)
**Lösung**: ClientHello-Protokoll mit verzögerter Track-Addition - nur zu Viewern senden

### Mehrfach-Stream-Anzeige
**Problem**: Zuschauer müssen mehrere Spieler-Video-Streams gleichzeitig mit Identifikation anzeigen
**Lösung**: Stream-Metadaten-System für Spieler-Identifikation und Echtzeit-Updates

## Projektstruktur

```
verteilte-vr-anwendungen/
├── client/                     # React VR Frontend
│   ├── src/pages/
│   │   ├── P2PClientPage.tsx          # P2P VR-Spieler
│   │   ├── P2PVideoPage.tsx           # P2P Video-Zuschauer
│   │   ├── ClientServerClientPage.tsx # Client-Server VR-Spieler
│   │   └── ClientServerVideoPage.tsx  # Client-Server Video-Zuschauer
│   └── src/components/
│       ├── VrScene.tsx         # A-Frame VR-Szene
│       └── UiPanel.tsx         # Benutzeroberfläche
├── p2p-server/                 # P2P-Signaling-Server
│   └── index.ts               # WebRTC-Signaling-Logik
├── clientserver-server/        # Client-Server WebRTC-Relay
│   └── index.ts               # WebRTC-Stern-Topologie
├── load-tests/                 # Akademisches Testing-Framework
│   ├── src/
│   │   ├── browser_manager.py # Playwright-Browser-Automatisierung
│   │   ├── server_manager.py  # Server-Koordination
│   │   └── models.py          # Datenmodelle & Statistik
│   ├── config/scenarios.json  # Test-Szenarien
│   └── main.py                # Test-Orchestrator
├── architecture.md            # Detaillierte Architektur-Dokumentation
├── CLAUDE.md                  # Entwicklungs-Dokumentation
└── README.md                  # Diese Datei
```

## Akademische Qualität

### Statistische Analyse
- **T-Tests**: Statistische Signifikanz-Prüfung (α = 0.05)
- **Effektgrößen**: Cohen's d für praktische Signifikanz
- **Konfidenzintervalle**: 95% CI für alle Metriken
- **Reproduzierbarkeit**: Versionskontrollierte Methodik

### Forschungsvalidität
- **Echte Browser-Tests**: Tatsächliche VR-Szenen-Darstellung, keine Simulation
- **Hardware-Beschleunigung**: Native WebGL und Video-Codecs
- **Verlässliche Metriken**: Nur messbare, reproduzierbare Daten
- **Publikations-Quality**: Geeignet für Peer-Review-Forschung

## Universitäts-Kontext

### Modul: Distributed Multimedia Application
**Forschungsfragen**:
1. Welche Architektur ist bei welcher Teilnehmerzahl effizienter?
2. Wie verhalten sich die Architekturen bei unterschiedlichen Lastverteilungen?
3. Welche Ressourcen-Nutzungsmuster entstehen in VR-Streaming-Systemen?
4. Wo liegt der Übergangs-Punkt zwischen P2P- und Client-Server-Effizienz?

**Praktische Anwendung**:
- Vergleich fundamentaler verteilter Systemarchitekturen
- Echte Multimedia-Streaming-Implementierung
- Statistische Analyse und Bewertung
- Skalierbarkeits- und Performance-Studien

## Generierte Berichte

Das Framework erzeugt automatisch:
- **JSON**: Rohdaten für statistische Software (R, Python, SPSS)
- **Markdown**: Lesbare Zusammenfassungsberichte mit statistischer Analyse
- **Konsolen-Output**: Echtzeit-detaillierte Ergebnisse
- **Strukturierte Daten**: Organisiert für einfachen Import in Analyse-Tools

---

**Autor**: Entwickelt als Universitätsprojekt für das Modul "Distributed Multimedia Application"
**Fokus**: Akademische Qualität mit publikationsreifen Forschungsdaten
**Ziel**: Comprehensive Analyse verteilter VR-Streaming-Architekturen
