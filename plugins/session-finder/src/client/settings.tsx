// The plugin's configuration page on the Plugins page (`plugins.bundle.config`).
// It stages edits in DSH's shared settings form and writes them on Save; the
// Host reads the volatile fields in place, so no restart is involved.
import {
  SettingsForm, SettingsFormModel, SettingsValueField, Switch, settingsNumberField,
  type SettingsFieldSpec, type SettingsFieldState, type SettingsFormActions, type SettingsFormScope, type SettingsFormShell,
} from '@deepseek-ai/dsh-client-ui-primitives';
import { useEffect, useState, type ReactNode } from 'react';
import type { IndexStatus } from '../shared/protocol.ts';
import type { Observable, SelectorHook, Translate } from './host.ts';
import { settingsCss } from './styles.ts';

/** Boolean switches the page edits, with the Host Config defaults. */
const SWITCHES = [
  ['includeAssistant', true],
  ['includeThinking', false],
  ['includeTools', false],
  ['includeTasks', false],
  ['includeSubagents', false],
  ['includeArchived', true],
] as const;

type SwitchField = (typeof SWITCHES)[number][0];

/** A switch staged as the text "true"/"false"; choosing the default clears the override. */
function booleanField(field: SwitchField, fallback: boolean): SettingsFieldSpec {
  return {
    field,
    format: value => String(typeof value === 'boolean' ? value : fallback),
    parse: text => text === String(fallback) ? { kind: 'clear' } : { kind: 'set', value: text === 'true' },
  };
}

export interface SettingsState extends SettingsFormShell {
  readonly fields: Readonly<Record<SwitchField | 'maxResults', SettingsFieldState>>;
}

export interface SettingsFace extends SettingsFormActions {
  readonly hooks: { readonly finderSettings: Observable<SettingsState> };
}

/** Bridge the Host entry's shared form onto this page's staged form. */
export function settingsController(scope: SettingsFormScope<Record<string, unknown>>): { face: SettingsFace; dispose: () => void } {
  const form = new SettingsFormModel(scope, [
    ...SWITCHES.map(([field, fallback]) => booleanField(field, fallback)),
    settingsNumberField('maxResults'),
  ]);
  const store = form.bind((): SettingsState => ({
    ...form.shell(),
    fields: {
      includeAssistant: form.field('includeAssistant'),
      includeThinking: form.field('includeThinking'),
      includeTools: form.field('includeTools'),
      includeTasks: form.field('includeTasks'),
      includeSubagents: form.field('includeSubagents'),
      includeArchived: form.field('includeArchived'),
      maxResults: form.field('maxResults'),
    },
  }));
  return { face: { hooks: { finderSettings: store }, ...form.actions() }, dispose: () => { form.dispose(); } };
}

export interface SettingsPageProps extends SettingsFormActions {
  readonly t: Translate;
  readonly view?: 'page' | 'summary';
  readonly useFinderSettings: SelectorHook<SettingsState>;
  readonly loadStatus: (signal: AbortSignal) => Promise<IndexStatus>;
}

/** How many Sessions the index holds, read once when the page opens. */
function IndexLine(props: { readonly t: Translate; readonly load: (signal: AbortSignal) => Promise<IndexStatus> }): ReactNode {
  const { t, load } = props;
  const [status, setStatus] = useState<IndexStatus | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).then(setStatus, () => { /* the palette reports Host failures */ });
    return () => { controller.abort(); };
  }, [load]);
  if (status === null) return null;
  const text = status.state === 'ready' && status.error === null
    ? t('status.ready', { count: status.totalSessions })
    : status.state === 'error' || status.error !== null
      ? t('status.error', { message: status.error ?? '' })
      : t('status.indexing', { done: status.indexedSessions, total: status.totalSessions });
  return <p className="sf-settings-status">{text}</p>;
}

function SwitchRow(props: { readonly t: Translate; readonly field: SwitchField; readonly state: SettingsFieldState;
  readonly disabled: boolean; readonly edit: (field: string, text: string) => void }): ReactNode {
  const { t, field } = props;
  return (
    <div className="sf-settings-row">
      <div className="sf-settings-text">
        <span className="sf-settings-label">{t(`set.${field}`)}</span>
        <p className="sf-settings-note">{t(`set.${field}.hint`)}</p>
      </div>
      <Switch
        checked={props.state.text === 'true'}
        label={t(`set.${field}`)}
        disabled={props.disabled}
        onChange={(next) => { props.edit(field, String(next)); }}
      />
    </div>
  );
}

export function SettingsPage(props: SettingsPageProps): ReactNode {
  const { t } = props;
  const state = props.useFinderSettings(snapshot => snapshot);
  if (props.view === 'summary') return null;
  const disabled = !state.writable || state.saving;
  const row = (field: SwitchField): ReactNode => (
    <SwitchRow key={field} t={t} field={field} state={state.fields[field]} disabled={disabled} edit={props.edit} />
  );
  return (
    <SettingsForm
      labels={{ unavailable: t('form.unavailable'), readOnly: t('form.readOnly'), saveFailed: t('form.saveFailed'), save: t('form.save'), saving: t('form.saving') }}
      state={state}
      onSave={props.save}
      onDiscard={props.discard}
    >
      <style>{settingsCss}</style>
      <div className="sf-settings-section">
        <div className="sf-settings-heading">{t('set.sources')}</div>
        <p className="sf-settings-note">{t('set.sources.hint')}</p>
        <IndexLine t={t} load={props.loadStatus} />
        {row('includeAssistant')}
        {row('includeThinking')}
        {row('includeTools')}
        {row('includeTasks')}
        {row('includeSubagents')}
      </div>
      <div className="sf-settings-divider" />
      <div className="sf-settings-section">
        <div className="sf-settings-heading">{t('set.results')}</div>
        {row('includeArchived')}
        <SettingsValueField
          id="session-finder-max-results"
          label={t('set.maxResults')}
          hint={t('set.maxResults.hint')}
          overriddenLabel={t('form.overridden')}
          resetLabel={t('form.reset')}
          invalidLabel={t('form.invalid')}
          placeholder="30"
          numeric
          disabled={disabled}
          {...state.fields.maxResults}
          onEdit={(text) => { props.edit('maxResults', text); }}
          onReset={() => { props.resetField('maxResults'); }}
        />
      </div>
    </SettingsForm>
  );
}
