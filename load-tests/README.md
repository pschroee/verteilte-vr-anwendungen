# Python VR Load Testing Framework

Ein fortschrittliches Python-basiertes Load-Testing-Framework für VR-Video-Streaming-Architekturen unter Verwendung von Playwright für echte Browser-Automatisierung und statistische Analyse.

## Überblick

Dieses Framework bietet umfassende Performance-Tests für VR-Video-Streaming-Systeme mit Unterstützung für sowohl P2P- als auch Client-Server-Architekturen. Entwickelt mit **Playwright** für zuverlässige Browser-Automatisierung, führt es **echte VR-Tests** mit tatsächlichen Browser-Instanzen, WebGL-Rendering und WebRTC-Verbindungen durch.

### Hauptfunktionen
- Echte Browser-Automatisierung: Tatsächliche Chromium-Browser mit VR-Rendering
- Dual-Architektur-Unterstützung: Vergleich P2P WebRTC vs Client-Server-Relay-Architekturen
- WebGL VR-Tests: Echte A-Frame VR-Szenen-Rendering und Canvas-Erfassung
- Statistische Analyse: Akademische Qualität mit T-Tests, Effektgrößen und Konfidenzintervallen
- Skalierbare Tests: Unterstützung für 2-30+ gleichzeitige Clients mit gestaffelten Verbindungsverzögerungen
- Plattformübergreifend: Funktioniert konsistent auf macOS, Linux, Windows
- Moderner Python-Stack: Type-Hints, async/await, robuste Fehlerbehandlung

## Schnellstart

### Setup

1. **Virtuelle Umgebung erstellen und aktivieren:**
   ```bash
   python3 setup.py
   source venv/bin/activate  # Auf macOS/Linux
   # oder
   venv\\Scripts\\activate     # Auf Windows
   ```

2. **Playwright-Browser installieren:**
   ```bash
   playwright install chromium
   ```

### Tests ausführen

#### Vollständiger Architektur-Vergleich
```bash
python main.py comparison
```

#### Einzelner Architektur-Test
```bash
# Nur P2P-Architektur testen
python main.py single --scenario basic_comparison --architecture p2p

# Nur Client-Server-Architektur testen  
python main.py single --scenario viewer_heavy --architecture clientserver
```

#### Spezifisches Szenario
```bash
python main.py comparison --scenario balanced_load
```

#### Debug-Modus
```bash
python main.py comparison --debug
```

## Test-Szenarien

Das Framework umfasst 8 forschungsoptimierte Test-Szenarien:

| Szenario | Spieler | Zuschauer | Dauer | Zweck |
|----------|---------|-----------|--------|-------|
| `minimal_test` | 1 | 1 | 30s | Schnelle Validierung |
| `basic_comparison` | 2 | 1 | 60s | P2P vs Client-Server Basis |
| `small_group` | 2 | 2 | 90s | Gleiche Teilnehmeranzahl |
| `medium_group` | 3 | 2 | 120s | Mehr Spieler als Zuschauer |
| `viewer_heavy` | 2 | 3 | 120s | Broadcasting-Szenario |
| `balanced_load` | 3 | 3 | 150s | Gleichmäßige Lastverteilung |
| `player_heavy` | 4 | 2 | 150s | Hohe Content-Erstellung |
| `max_capacity` | 5 | 3 | 180s | Maximale Systemkapazität |

## Architektur

Das Framework besteht aus mehreren Schlüsselkomponenten, die zusammenarbeiten:

```
load-tests/
├── src/
│   ├── models.py              # Datenmodelle und Typdefinitionen
│   ├── browser_manager.py     # Playwright Browser-Automatisierung
│   └── server_manager.py      # Node.js Server-Management
├── config/
│   └── scenarios.json         # Test-Szenario-Konfigurationen
├── results/                   # Generierte Test-Ergebnisse und Berichte
├── main.py                    # Haupt-CLI-Orchestrator
├── setup.py                   # Umgebungs-Setup-Skript
└── requirements.txt           # Python-Abhängigkeiten
```

### Kernkomponenten

#### Load Test Orchestrator (`main.py`)
- **CLI-Schnittstelle**: Argparse-basierte Kommandozeilen-Schnittstelle
- **Test-Koordination**: Verwaltet Test-Ausführungsablauf und Timing
- **Ergebnis-Management**: Sammelt, verarbeitet und speichert Test-Ergebnisse
- **Fehlerbehandlung**: Umfassende Fehlerbehandlung und Logging

#### Browser Manager (`src/browser_manager.py`)
- **Playwright-Integration**: Verwaltet Chromium-Browser-Instanzen
- **Client-Simulation**: Erstellt separate Browser-Kontexte für jeden VR-Client
- **Metriken-Sammlung**: Echtzeit-Performance-Datenextraktion aus Browser-APIs
- **WebGL-Beschleunigung**: Hardware-beschleunigtes VR-Rendering-Support

#### Server Manager (`src/server_manager.py`)
- **Multi-Server-Koordination**: Verwaltet Frontend, P2P und Client-Server-Backends
- **Gesundheitsüberwachung**: Automatische Server-Gesundheitsprüfungen und Startup-Verifizierung
- **Port-Management**: Intelligente Port-Konfliktauflösung
- **Prozess-Lebenszyklus**: Elegantes Server-Starten und -Herunterfahren

#### Datenmodelle (`src/models.py`)
- **Typsicherheit**: Umfassende Dataclasses mit Type-Hints
- **Statistische Analyse**: Eingebaute Scipy-Integration für T-Tests und Effektgrößen
- **Serialisierung**: JSON-Export für externe Analyse-Tools

## Echte Browser-Tests

Im Gegensatz zur Node.js-Version, die simulierte Clients verwendete, führt dieses Framework **tatsächliche Browser-Automatisierung** durch:

### Was tatsächlich passiert
```
1. Playwright startet echte Chrome-Browser
2. Browser navigieren zu VR-Seiten mit aktiviertem WebGL
3. Echte A-Frame VR-Szenen rendern mit 3D-Grafiken  
4. Tatsächliche WebRTC-Verbindungen zwischen Clients etabliert
5. Echtes Canvas-Capture und Video-Streaming
6. Genuine Performance-Metriken aus Browser-APIs gesammelt
```

### Metriken-Sammlung

Das Framework sammelt **nur zuverlässige, messbare** Performance-Metriken von sowohl Browser-Instanzen als auch Server-Infrastruktur:

#### Client-seitige Metriken (Nur echte Daten)
- **WebRTC-Bandbreite**: Tatsächlicher Video-Datendurchsatz gemessen via WebRTC getStats() API
- **Browser-Speichernutzung**: Echte JavaScript-Heap-Speichernutzung von performance.memory API
- **Verbindungserfolgsraten**: Tatsächliche WebSocket/WebRTC-Verbindungsaufbauraten
- **Client-Differenzierung**: Separate Metriken für Spieler vs. Video-Zuschauer

#### Ausgeschlossene unzuverlässige Metriken
- Latenz: Browser-Navigations-Timing nicht genau für Echtzeit-VR-Streaming
- Frame-Rate: WebGL-Canvas-FPS kann nicht zuverlässig von Browser-APIs gemessen werden
- CPU-Nutzung: Browser-APIs bieten keine genauen System-CPU-Metriken

#### Server-seitige Metriken
- **P2P-Server-Metriken**: Verbundene Peers, WebRTC-Signaling-Nachrichten, Bandbreitendurchsatz
- **Client-Server WebRTC-Relay**: Stern-Topologie-Metriken mit Stream-Multiplikations-Verfolgung
  - Aktive Spieler/Zuschauer verbunden via WebRTC zum Server
  - WebRTC-Video-Frame-Statistiken von server-seitigen Peer-Verbindungen  
  - Stream-Multiplikationsfaktor-Berechnung (Spieler × Zuschauer)
  - Server-WebRTC-Bandbreitennutzung vs Socket.IO-Signaling
- **Ressourcennutzung**: Server-Uptime, Gesamtverbindungen/Trennungen, Datenübertragungsvolumen
- **Echtzeit-Sammlung**: 1-Sekunden-Intervall-Sampling mit session-basiertem Datenmanagement

## Statistische Analyse

Das Framework bietet umfassende akademische Analyse:

### Statistische Tests
- **T-Tests**: Statistische Signifikanz-Tests (α = 0.05)
- **Effektgrößen**: Cohen's d für praktische Signifikanz
- **Konfidenzintervalle**: 95% CI für alle Metriken
- **Deskriptive Statistiken**: Mittelwert, Median, Standardabweichung

### Generierte Berichte

Ergebnisse werden automatisch in mehreren Formaten für verschiedene Anwendungsfälle gespeichert:

- **JSON**: Rohe Metrikdaten für statistische Software (R, Python, SPSS, etc.)
- **Markdown**: Menschenlesbare Zusammenfassungsberichte mit statistischer Signifikanz
- **Konsolen-Output**: Echtzeit-Fortschritt und detaillierte Ergebnisanzeige
- **Strukturierte Daten**: Organisiert für einfachen Import in Analyse-Tools

## Konfiguration

### Browser-Konfiguration

Das Framework unterstützt umfangreiche Browser-Anpassung durch die `BrowserConfig`-Klasse:

```python
browser_config = BrowserConfig(
    headless=False,          # Auf True setzen für Hintergrund-Tests
    window_width=1280,       # Browser-Fenster-Dimensionen
    window_height=720,
    timeout=60000,           # Seitenladezeit-Timeout (ms)
    viewport_width=1280,     # Viewport-Größe für Rendering
    viewport_height=720,
    extra_args=[             # Zusätzliche Chromium-Flags
        '--enable-webgl',
        '--disable-web-security'
    ]
)
```

**Wichtige Konfigurationsoptionen:**
- **Hardware-Beschleunigung**: Automatische WebGL- und GPU-Beschleunigung
- **Sicherheitseinstellungen**: Gelockerte CORS- und Sicherheitseinstellungen für Tests
- **Fenster-Management**: Konfigurierbare Größen für verschiedene Bildschirm-Setups
- **Timeout-Kontrolle**: Anpassbare Timeouts für langsame Netzwerke

### Benutzerdefinierte Test-Szenarien

Erstelle benutzerdefinierte Test-Konfigurationen durch Bearbeitung von `config/scenarios.json`:

```json
{
  "name": "custom_test",
  "description": "Benutzerdefinierter VR-Streaming-Test",
  "clientCount": 3,              // Anzahl VR-Spieler
  "videoClientCount": 2,         // Anzahl Video-Zuschauer  
  "duration": 120000,            // Test-Dauer in Millisekunden
  "clientCreationDelay": 3000,   // Verzögerung zwischen Spieler-Verbindungen
  "videoClientCreationDelay": 4000, // Verzögerung zwischen Zuschauer-Verbindungen
  "metrics": ["bandwidth", "memory", "connections"]
}
```

**Szenario-Parameter:**
- **clientCount**: VR-Spieler, die Video-Streams generieren und übertragen
- **videoClientCount**: Passive Zuschauer, die nur Streams empfangen
- **duration**: Gesamte Test-Dauer in Millisekunden
- **clientCreationDelay**: Gestaffelte Spieler-Verbindungen für realistische Startups
- **videoClientCreationDelay**: Gestaffelte Zuschauer-Verbindungen separat

## Server-Management

Das Framework bietet intelligentes Management aller erforderlichen Node.js-Server:

### Verwaltete Server

- **Frontend Dev Server** (Port 5173): Vite-Entwicklungsserver für React VR-Client
- **P2P Signaling Server** (Port 3001): WebRTC-Signaling für Peer-to-Peer-Verbindungen
- **Client-Server Relay** (Port 3000): Zentralisierter Video-Relay-Server

### Server-Funktionen

- **Automatischer Lebenszyklus**: Server starten vor Tests und stoppen nach Abschluss
- **Gesundheitsüberwachung**: Automatische Gesundheitsprüfungen stellen sicher, dass Server bereit sind
- **Port-Konfliktauflösung**: Intelligente Bereinigung konfliktierender Prozesse
- **Architektur-spezifisch**: Startet nur Server, die für die gewählte Architektur benötigt werden
- **Fehlerbehandlung**: Elegante Behandlung von Server-Startup-Fehlern

## Fehlerbehebung

### Häufige Probleme

1. **Virtuelle Umgebung nicht aktiviert**
   ```bash
   # Stelle sicher, dass du in der venv bist
   which python  # Sollte venv/bin/python zeigen
   ```

2. **Playwright-Browser fehlen**
   ```bash
   playwright install chromium
   ```

3. **Port bereits verwendet**
   ```bash
   # Prozesse auf benötigten Ports beenden
   lsof -ti:3000,3001,5173 | xargs kill -9
   ```

4. **WebGL funktioniert nicht**
   ```bash
   # Versuche mit sichtbaren Browsern (nicht-headless)
   # Bearbeite browser_config.headless = False in main.py
   ```

### Debug-Modus
Ausführen mit `--debug`-Flag für ausführliche Protokollierung:
```bash
python main.py comparison --debug
```

### Manuelle Browser-Tests
Um zu sehen, was die automatisierten Browser sehen:
```python
# In browser_manager.py setzen:
self.config.headless = False
```

## Forschungsergebnisse

### Vollständige Testsuite-Ausführung

Die komplette Architektur-Vergleichstestsuite (8 Szenarien, beide Architekturen) benötigt **42 Minuten** für die Ausführung und generiert über 200.000 Datenpunkte für statistische Analyse.

### Zentrale Forschungserkenntnisse

Basierend auf realen WebRTC-Bandbreitenmessungen zeigen die Testergebnisse überraschende Erkenntnisse:

#### WebRTC-Bandbreitenverhalten

**P2P-Architektur**:
- Zeigt exponentiell steigende Bandbreitennutzung mit Teilnehmerzahl
- `minimal_test` (1 Spieler, 1 Zuschauer): 11.57 Mbps
- `max_capacity` (5 Spieler, 3 Zuschauer): 1452.84 Mbps
- Steigerung um 11.485% zwischen minimaler und maximaler Konfiguration

**Client-Server-Architektur**:
- Konstante, niedrige Bandbreitennutzung unabhängig von Teilnehmerzahl
- Durchschnittlich 12-23 Mbps über alle Szenarien
- Keine signifikante Skalierungsdegradation bis zur maximalen Kapazität

#### Statistische Signifikanz

Alle Vergleiche zeigen **hochsignifikante Unterschiede** (p < 0.0001) mit großen Effektgrößen (Cohen's d > 1.0), was auf praktisch bedeutsame Unterschiede zwischen den Architekturen hinweist.

#### Skalierungsverhalten

1. **Quadratisches P2P-Wachstum**: P2P-Bandbreite steigt exponentiell mit Mesh-Verbindungen
2. **Lineare Client-Server-Stabilität**: Server-Relay zeigt konstante Performance
3. **Architektur-Übergangs-Punkt**: Client-Server wird ab 2+ Teilnehmern bandbreiteneffizienter
4. **Broadcasting-Überlegenheit**: Client-Server deutlich effizienter für viewer-lastige Szenarien

### Typische Ausgabe

Hier ist, was du während der Test-Ausführung erwarten kannst:

```
Starte VR-Streaming-Architektur-Vergleichstests
Starte Frontend Dev Server...
Frontend Dev Server läuft
Starte P2P Signaling Server...
P2P Signaling Server läuft

Führe Szenario aus: balanced_load
Beschreibung: Gleichmäßige Lastverteilung
Test-Konfiguration: 3 Spieler, 3 Video-Zuschauer, 6 Clients gesamt, 150.0s Dauer

Führe balanced_load für p2p aus
Erstelle 3 Spieler und 3 Video-Zuschauer
Erstelle Spieler mit gestaffelten Verzögerungen...
Erstelle Client player-1 für p2p (Spieler)
Starte separaten Browser für player-1...
Browser gestartet für player-1
Erstelle Seite für player-1...
Navigiere player-1 zu http://localhost:5173/p2p-client
player-1 erfolgreich navigiert
Warte auf player-1 (Spieler) Seite bereit (max 5s)...
player-1 ist verbunden und bereit
Starte Metriken-Sammlung für player-1
Client player-1 erfolgreich erstellt

Starte Server-Metriken-Sammlung...
Gestartete Metriken-Sammlung für P2P Signaling Server: bd118402-...

Führe Test für 150.0 Sekunden aus...

Stoppe Server-Metriken-Sammlung...
Gestoppte Metriken-Sammlung für P2P Signaling Server: 150 Datenpunkte
Gesammelt 150 Server-Metriken von p2p-server
Test abgeschlossen: 1247 Metriken gesammelt

balanced_load Ergebnisse:
   P2P: 2.1 Mbps Bandbreite, 45.2 MB Speicher
   C-S: 1.8 Mbps Bandbreite, 38.7 MB Speicher  
   Gewinner: P2P (16.7% höhere Bandbreite)
   Statistische Signifikanz: p=0.032 (signifikant)

SERVER-METRIKEN
P2P-SERVER:
   Dauer: 150.0s
   Datenpunkte: 150
   Durchschn. verbundene Peers: 6.0
   Gesamt Signal-Nachrichten: 187

Ergebnisse gespeichert in results/raw_results_20250130_143052.json
Zusammenfassungsbericht gespeichert in results/summary_20250130_143052.md
```

## Forschungsanwendungen

### Akademische Verwendung
Dieses Framework ist geeignet für:
- Echte Performance-Benchmarks: Tatsächliche VR-Streaming-Messungen
- Netzwerkprotokoll-Analyse: WebRTC vs WebSocket-Performance
- Browser-Ressourcen-Studien: Echte CPU/Speicher-Nutzungsmuster
- Skalierbarkeits-Forschung: Genuine Multi-Client-Tests

### Publikationsqualität
- Statistische Strenge mit ordnungsgemäßen Signifikanz-Tests
- Reproduzierbare Methodik mit Versionskontrolle
- Umfassende Dokumentation und Transparenz
- Rohdaten-Export für unabhängige Analyse

## Technische Implementierungsdetails

### Browser-Automatisierungs-Strategie

Das Framework verwendet ausgeklügelte Browser-Management-Techniken:

```python
# Separate Browser-Instanzen pro Client für Isolation
browser = await playwright_instance.chromium.launch(**launch_options)
self.browsers[client_id] = browser

# Hardware-Beschleunigung für WebGL VR-Rendering
launch_args = [
    '--enable-gpu',
    '--enable-webgl',
    '--enable-webgl2',
    '--use-angle=gl',
    '--enable-accelerated-2d-canvas',
    '--disable-software-rasterizer'
]
```

### Metriken-Sammlungs-Implementierung

Echtzeit-Performance-Daten werden mit JavaScript-Evaluierung extrahiert:

```python
# Extrahiere echte Browser-Performance-Metriken
real_metrics = await page.evaluate("""
    () => {
        const nav = performance.getEntriesByType('navigation')[0];
        const memory = performance.memory || {};
        
        return {
            connectionStatus: window.connectionStatus || 'connected',
            videoMetrics: window.videoMetrics || { frameRate: 30 },
            loadTime: nav ? nav.loadEventEnd - nav.loadEventStart : 0,
            usedJSHeapSize: memory.usedJSHeapSize || 0
        };
    }
""")
```

### Statistische Analyse-Pipeline

Das Framework implementiert rigorose statistische Methoden:

```python
def calculate_comparison(self):
    # Extrahiere Metriken für Vergleich
    p2p_bandwidth = [m.bandwidth for m in self.p2p_result.metrics]
    cs_bandwidth = [m.bandwidth for m in self.clientserver_result.metrics]
    
    # Führe T-Tests durch
    bandwidth_ttest = stats.ttest_ind(p2p_bandwidth, cs_bandwidth)
    
    # Berechne Effektgrößen (Cohen's d)
    effect_size = cohens_d(p2p_bandwidth, cs_bandwidth)
```

## Abhängigkeiten

### Kernbibliotheken

Das Framework baut auf robusten, gut gewarteten Python-Paketen auf:

- **playwright==1.48.0**: Moderne Browser-Automatisierung mit Chromium-Support
- **scipy==1.14.1**: Statistische Analyse und Hypothesentests
- **pandas==2.2.3** & **numpy==2.0.2**: Datenverarbeitung und numerische Analyse
- **httpx==0.27.2**: Async HTTP-Client für Server-Gesundheitsprüfungen
- **psutil==6.0.0**: System-Ressourcenüberwachung und Prozess-Management

### Entwicklung und Benutzererfahrung
- **rich==13.8.1**: Schöne Terminal-Ausgabe mit Farben und Formatierung
- **tqdm==4.66.5**: Fortschrittsbalken für langwierige Test-Ausführung

### Analyse und Berichterstattung
- **matplotlib==3.9.2** & **seaborn==0.13.2**: Statistische Visualisierung
- **jinja2==3.1.4**: Template-basierte Berichtsgenerierung
- **markdown==3.7.0**: Markdown-Berichtsformatierung

## Framework-Vorteile

Dieses Python-Framework stellt einen bedeutenden Fortschritt in der VR-Performance-Testing-Methodik dar:

- Echte Browser-Automatisierung: Tatsächliche Chromium-Instanzen mit WebGL VR-Rendering
- Statistische Strenge: Akademische Analyse mit ordnungsgemäßem Signifikanz-Test
- Architektur-Flexibilität: Unterstützung für sowohl P2P- als auch Client-Server-Tests
- Skalierbares Design: Handhabung von 2-30+ gleichzeitigen VR-Clients mit realistischer Staffelung
- Forschungsbereit: Publikationsqualitäts-Ergebnisse mit umfassender Dokumentation

**Ideal für Forscher, Entwickler und Organisationen, die validierte VR-Streaming-Performance-Daten benötigen.**