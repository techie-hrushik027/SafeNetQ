import { useEffect, useRef, useState, type MouseEvent } from "react";
import { OperatorView } from "./components/operatotview";
import { TechnicianView } from "./components/TechnicianView";
import { ViewStage, ViewSwitcher, type DashboardMode } from "./components/ViewSwitcher";
import { AuroraField } from "./components/AuroraField";
import { TelemetryIntroSequence, TelemetryTitleReveal } from "./components/TelemetryIntroSequence";
import { useTelemetry } from "./hooks/useTelemetry";
import { ZapOff } from "lucide-react";
import { formatIstTimestamp } from "./utils/date";

function App() {
  const [currentView, setCurrentView] = useState<DashboardMode>("monitor");
  const [hasScrolled, setHasScrolled] = useState(false);
  const [isButtonLoading, setIsButtonLoading] = useState(false);
  const loadingTimer = useRef<number | null>(null);
  const allowButtonClick = useRef(false);

  useEffect(() => {
    const appTopbar = document.querySelector<HTMLElement>(".app-topbar");
    const updateScrollState = () => {
      setHasScrolled(window.scrollY > 80);
      if (appTopbar) {
        const height = `${appTopbar.offsetHeight}px`;
        if (document.documentElement.style.getPropertyValue("--app-topbar-height") !== height) {
          document.documentElement.style.setProperty("--app-topbar-height", height);
        }
      }
    };
    updateScrollState();
    window.addEventListener("scroll", updateScrollState, { passive: true });
    window.addEventListener("resize", updateScrollState);
    const resizeObserver = appTopbar ? new ResizeObserver(updateScrollState) : null;
    if (appTopbar) resizeObserver?.observe(appTopbar);
    return () => {
      window.removeEventListener("scroll", updateScrollState);
      window.removeEventListener("resize", updateScrollState);
      resizeObserver?.disconnect();
      if (loadingTimer.current !== null) window.clearTimeout(loadingTimer.current);
    };
  }, []);

  const {
    isConnected, mqttConnected, databaseConnected, deviceOnline, onlineSince, lastTelemetryAt, offlineAlertAt, now, noTelemetryReceived, logsError, logs, deviceMessages, commandResult,
    rmsHistory, pzemData, hifData, detectorData, detectorState, tripReason, relayState, sendCommand
  } = useTelemetry();

  const handleTripRelay = () => sendCommand('trip');
  const handleResetRelay = () => sendCommand('reset');
  const handleButtonClick = (event: MouseEvent<HTMLDivElement>) => {
    if (allowButtonClick.current || !(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>('button');
    if (!button) return;

    event.preventDefault();
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
    setIsButtonLoading(true);
    if (loadingTimer.current !== null) window.clearTimeout(loadingTimer.current);
    loadingTimer.current = window.setTimeout(() => {
      setIsButtonLoading(false);
      allowButtonClick.current = true;
      button.click();
      allowButtonClick.current = false;
    }, 2000);
  };

  return (
    <div className="app-shell min-h-screen text-gray-100 font-sans" onClickCapture={handleButtonClick}>
      <AuroraField />

      {isButtonLoading && (
        <div className="button-loading-overlay" role="status" aria-live="assertive" aria-label="Loading">
          <div className="energy-loader">
            <div className="energy-loader__label">Processing command</div>
            <div className="energy-loader__track" aria-hidden="true">
              <span className="energy-loader__progress" />
              <span className="energy-loader__energy" />
              <span className="energy-loader__flash" />
            </div>
            <div className="energy-loader__status">Loading<span aria-hidden="true">...</span></div>
          </div>
        </div>
      )}

      {/* Top Navbar (LogicMonitor Style) */}
      <nav className={`app-topbar bg-[#0b1426] text-white px-6 py-4 flex justify-between items-center shadow-md${hasScrolled ? " is-scrolled" : ""}`}>
        <div className="flex items-center gap-3">
          <ZapOff className={`app-brand-mark text-emerald-400${hasScrolled ? " is-scrolled" : ""}`} size={28} aria-hidden="true" />
          <span className="safenetq-brand text-xl font-bold tracking-wider">SafeNetQ</span>
        </div>

        <div className="app-nav-controls">

          {/* Dynamic Broker Status Badge */}
          <div className="app-nav-statuses">
            <div className={`connection-badge text-xs font-medium px-3 py-1 rounded-full border ${isConnected
              ? 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20'
              : 'text-red-400 bg-red-400/10 border-red-400/20'
              }`}>
              Bridge: {isConnected ? 'Connected' : 'Disconnected'}
            </div>
            <div className={`connection-badge text-xs font-medium px-3 py-1 rounded-full border ${mqttConnected ? 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20' : 'text-red-400 bg-red-400/10 border-red-400/20'}`}>
              MQTT: {mqttConnected ? 'Connected' : 'Disconnected'}
            </div>
            <div className={`connection-badge text-xs font-medium px-3 py-1 rounded-full border ${databaseConnected ? 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20' : 'text-amber-300 bg-amber-400/10 border-amber-400/20'}`}>
              MySQL: {databaseConnected ? 'Connected' : 'Unavailable'}
            </div>
            <div className={`connection-badge device-status-badge text-xs font-medium px-3 py-1 rounded-full border ${deviceOnline === true
              ? 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20'
              : deviceOnline === false ? 'text-amber-300 bg-amber-400/10 border-amber-400/20' : 'text-slate-300 bg-slate-400/10 border-slate-400/20'}`}>
              <strong>DEVICE: {deviceOnline === null ? 'Checking' : deviceOnline ? 'ONLINE' : 'OFFLINE'}</strong>
              {deviceOnline === true && onlineSince !== null && <span>Online since {formatIstTimestamp(onlineSince)}</span>}
              {deviceOnline === false && lastTelemetryAt !== null && <span>Offline since {formatIstTimestamp(lastTelemetryAt)}</span>}
            </div>
          </div>

        </div>
      </nav>

      {offlineAlertAt !== null && (
        <div className="device-offline-toast" role="status" aria-live="polite">
          ESP32 Disconnected — No telemetry received since {formatIstTimestamp(offlineAlertAt)}
        </div>
      )}

      <TelemetryIntroSequence />
      <TelemetryTitleReveal />

      {/* Main Content Area */}
      <main className="app-main p-8 max-w-7xl mx-auto">
        <div className="view-switcher-dock" id="telemetry-views">
          <ViewSwitcher activeView={currentView} onViewChange={setCurrentView} />
        </div>

        <section className="telemetry-dashboard" id="telemetry-dashboard" aria-label="SafeNetQ dashboard">
          <ViewStage activeView={currentView}>
            <OperatorView pzemData={pzemData} hifData={hifData} detectorData={detectorData} rmsHistory={rmsHistory} detectorState={detectorState} tripReason={tripReason} relayState={relayState} deviceOnline={deviceOnline} lastTelemetryAt={lastTelemetryAt} now={now} noTelemetryReceived={noTelemetryReceived} />
            <TechnicianView
              logs={logs}
              deviceMessages={deviceMessages}
              logsError={logsError}
              mqttConnected={mqttConnected}
              databaseConnected={databaseConnected}
              commandResult={commandResult}
              relayState={relayState}
              onTripRelay={handleTripRelay}
              onResetRelay={handleResetRelay}
            />
          </ViewStage>
        </section>
      </main>

      <footer className="app-footer">
        <p>© 2026 SafeNetQ. Owned &amp; developed by Hrushikesh Kapre. All rights reserved.</p>
        <p>Prototype Status: This website and hardware monitoring dashboard are currently under active development. Features and live readings may change.</p>
      </footer>
    </div>
  );
}

export default App;
