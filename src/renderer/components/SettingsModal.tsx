import { useState } from 'react';
import { CheckCircle2, FolderOpen, KeyRound, RefreshCw, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { CookieBrowserPreference, ThemePreference } from '@shared/types';
import { useUniverseStore } from '../store/useUniverseStore';

const APPLE_EASE = [0.23, 1, 0.32, 1] as const;

export function SettingsModal() {
  const open = useUniverseStore((s) => s.settingsOpen);
  const setOpen = useUniverseStore((s) => s.setSettingsOpen);
  const preferences = useUniverseStore((s) => s.preferences);
  const setPreferences = useUniverseStore((s) => s.setPreferences);
  const engines = useUniverseStore((s) => s.engines);
  const setEngines = useUniverseStore((s) => s.setEngines);
  const license = useUniverseStore((s) => s.license);
  const setLicense = useUniverseStore((s) => s.setLicense);
  const showToast = useUniverseStore((s) => s.showToast);

  const [licenseInput, setLicenseInput] = useState('');
  const [updatingYtDlp, setUpdatingYtDlp] = useState(false);

  const updateTheme = async (theme: ThemePreference) => {
    const next = (await window.universe?.setPreferences({ theme })) ?? { ...preferences, theme };
    setPreferences(next);
  };

  const updateCookieBrowser = async (downloaderCookieBrowser: CookieBrowserPreference) => {
    const next = (await window.universe?.setPreferences({ downloaderCookieBrowser })) ?? {
      ...preferences,
      downloaderCookieBrowser,
    };
    setPreferences(next);
    showToast('Preferência de download atualizada.');
  };

  const handlePickSaveDir = async () => {
    const chosen = await window.universe?.pickDefaultSaveDir();
    if (chosen) {
      setPreferences({ ...preferences, defaultSaveDir: chosen });
      showToast('Pasta padrão atualizada.');
    }
  };

  const handleCleanTemp = async () => {
    const res = await window.universe?.cleanTempStorage();
    showToast(`${res?.removedFiles ?? 0} arquivo(s) temporário(s) removidos.`);
  };

  const handleUpdateYtDlp = async () => {
    if (!window.universe || updatingYtDlp) return;
    setUpdatingYtDlp(true);
    try {
      const updated = await window.universe.updateYtDlp();
      const refreshed = await window.universe.listEngines();
      setEngines(refreshed);
      showToast(`yt-dlp atualizado (${updated.version ?? 'mais recente'}).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Falha ao atualizar yt-dlp.');
    } finally {
      setUpdatingYtDlp(false);
    }
  };

  const handleActivateLicense = async () => {
    if (!licenseInput.trim() || !window.universe) return;
    const status = await window.universe.activateLicense(licenseInput.trim());
    setLicense(status);
    if (status.valid) {
      setLicenseInput('');
      showToast('Licença ativada offline.');
    } else {
      showToast(status.reason ?? 'Chave inválida.');
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="workbench-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Preferências"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => setOpen(false)}
        >
          <motion.div
            className="workbench-sheet glass-sheet"
            style={{ width: 'min(660px, 100%)' }}
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.22, ease: APPLE_EASE }}
            onClick={(e) => e.stopPropagation()}
          >
        <div className="workbench-header">
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>Preferências</h2>
          <button type="button" className="icon-btn" aria-label="Fechar" onClick={() => setOpen(false)}>
            <X size={16} />
          </button>
        </div>

        <div className="workbench-body">
          {/* Aparência */}
          <div className="surface-well" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: 14 }}>Aparência</div>
              <div style={{ fontSize: 12, color: 'var(--label-secondary)' }}>
                Acompanha o tema do sistema por padrão.
              </div>
            </div>
            <div className="segmented">
              {(['system', 'light', 'dark'] as ThemePreference[]).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  className="segmented-item"
                  data-active={preferences.theme === opt ? 'true' : 'false'}
                  onClick={() => updateTheme(opt)}
                >
                  {opt === 'system' ? 'Sistema' : opt === 'light' ? 'Claro' : 'Escuro'}
                </button>
              ))}
            </div>
          </div>

          {/* Salvamento e temporários */}
          <div className="surface-well" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>Pasta padrão de saída</div>
                <div
                  className="mono"
                  style={{
                    fontSize: 12,
                    color: 'var(--label-secondary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {preferences.defaultSaveDir || 'Downloads/Universe'}
                </div>
              </div>
              <button type="button" className="btn" onClick={handlePickSaveDir}>
                <FolderOpen size={14} />
                Alterar
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 14 }}>Área temporária</div>
                <div style={{ fontSize: 12, color: 'var(--label-secondary)' }}>
                  Arquivos temporários são limpos automaticamente após 24h.
                </div>
              </div>
              <button type="button" className="btn btn-subtle" onClick={handleCleanTemp}>
                <Trash2 size={14} />
                Limpar agora
              </button>
            </div>
          </div>

          {/* Motores (Engines) */}
          <div className="surface-well" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Motores locais (Engines)</div>
            {engines.map((eng) => (
              <div
                key={eng.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  paddingTop: 6,
                  borderTop: '1px solid var(--separator)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 500 }}>{eng.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--label-secondary)' }}>
                    {eng.version ? `${eng.description} · ${eng.version}` : eng.description}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  {eng.id === 'yt-dlp' && eng.canUpdate && (
                    <button
                      type="button"
                      className="btn"
                      style={{ minHeight: 28, padding: '0 10px', fontSize: 12 }}
                      disabled={updatingYtDlp}
                      onClick={handleUpdateYtDlp}
                    >
                      <RefreshCw size={12} />
                      {updatingYtDlp ? 'Atualizando…' : 'Atualizar'}
                    </button>
                  )}
                  <span
                    className="wave-badge"
                    style={{
                      color: eng.installed ? 'var(--green-text)' : 'var(--label-secondary)',
                    }}
                  >
                    {eng.installed ? 'Pronto' : `Onda ${eng.wave}`}
                  </span>
                </div>
              </div>
            ))}

            {/* Discreet collapsed advanced option for restricted social links */}
            <details style={{ marginTop: 6, borderTop: '1px solid var(--separator)', paddingTop: 10 }}>
              <summary style={{ cursor: 'pointer', fontSize: 12, color: 'var(--label-secondary)' }}>
                Opções avançadas de download
              </summary>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 10 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 500 }}>Sessão local do navegador (opcional)</div>
                  <div style={{ fontSize: 11, color: 'var(--label-secondary)' }}>
                    Desativado por padrão. Use apenas se uma plataforma exigir sessão para um link restrito.
                  </div>
                </div>
                <select
                  className="select"
                  style={{ width: 150 }}
                  value={preferences.downloaderCookieBrowser ?? 'none'}
                  onChange={(e) => updateCookieBrowser(e.target.value as CookieBrowserPreference)}
                >
                  <option value="none">Desativado</option>
                  <option value="chrome">Chrome</option>
                  <option value="firefox">Firefox</option>
                  <option value="edge">Edge</option>
                  <option value="brave">Brave</option>
                  <option value="safari">Safari</option>
                </select>
              </div>
            </details>
          </div>

          {/* Licença offline */}
          <div className="surface-well" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <KeyRound size={15} color="var(--accent-text)" />
              <span style={{ fontWeight: 600, fontSize: 14 }}>Licença vitalícia (offline)</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--label-secondary)' }}>
              <CheckCircle2 size={14} color={license.valid ? 'var(--green-text)' : 'var(--warning)'} />
              <span>
                {license.valid
                  ? license.holder ?? 'Ativa'
                  : license.reason ?? 'Aguardando ativação'}
              </span>
            </div>
            {license.enforcementEnabled && !license.valid && (
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input mono"
                  placeholder="UNIV1...."
                  value={licenseInput}
                  onChange={(e) => setLicenseInput(e.target.value)}
                />
                <button type="button" className="btn btn-primary" onClick={handleActivateLicense}>
                  Ativar
                </button>
              </div>
            )}
          </div>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
