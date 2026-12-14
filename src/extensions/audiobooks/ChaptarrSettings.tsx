import Badge from '@app/components/Common/Badge';
import Button from '@app/components/Common/Button';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import Modal from '@app/components/Common/Modal';
import useToasts from '@app/hooks/useToasts';
import { Transition } from '@headlessui/react';
import {
  BookOpenIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
} from '@heroicons/react/24/solid';
import type { ChaptarrSettings as Server } from '@server/extensions/audiobooks/chaptarr/types';
import axios from 'axios';
import { useState } from 'react';
import useSWR from 'swr';

const API = '/api/v1/audiobook/settings/chaptarr';

interface TestResult {
  version: string;
  qualityProfiles: { id: number; name: string }[];
  metadataProfiles: { id: number; name: string }[];
  rootFolders: { id: number; path: string }[];
}

type Draft = Omit<Server, 'id'>;

const emptyDraft: Draft = {
  name: 'Chaptarr',
  hostname: '',
  port: 8789,
  apiKey: '',
  useSsl: false,
  baseUrl: '',
  qualityProfileId: 0,
  metadataProfileId: 0,
  rootFolderPath: '',
  searchOnAdd: true,
  isDefault: true,
  externalUrl: '',
  syncEnabled: true,
};

const Row = ({
  label,
  tip,
  children,
}: {
  label: string;
  tip?: string;
  children: React.ReactNode;
}) => (
  <div className="form-row">
    <label className="text-label">
      {label}
      {tip && <span className="label-tip">{tip}</span>}
    </label>
    <div className="form-input-area">
      <div className="form-input-field">{children}</div>
    </div>
  </div>
);

const ChaptarrModal = ({
  server,
  onClose,
  onSaved,
}: {
  server?: Server;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const { addToast } = useToasts();
  const [draft, setDraft] = useState<Draft>(server ?? emptyDraft);
  const [test, setTest] = useState<TestResult>();
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const runTest = async () => {
    setTesting(true);
    try {
      const res = await axios.post<TestResult>(`${API}/test`, draft);
      setTest(res.data);
      // Sensible defaults: the audiobook profiles and the only root folder.
      setDraft((d) => ({
        ...d,
        qualityProfileId:
          d.qualityProfileId ||
          (
            res.data.qualityProfiles.find((p) => /audio/i.test(p.name)) ??
            res.data.qualityProfiles[0]
          )?.id ||
          0,
        metadataProfileId:
          d.metadataProfileId ||
          (
            res.data.metadataProfiles.find((p) => /audio/i.test(p.name)) ??
            res.data.metadataProfiles[0]
          )?.id ||
          0,
        rootFolderPath: d.rootFolderPath || res.data.rootFolders[0]?.path || '',
      }));
      addToast(`Connected to Chaptarr ${res.data.version}.`, {
        appearance: 'success',
        autoDismiss: true,
      });
    } catch {
      addToast('Failed to connect to Chaptarr.', {
        appearance: 'error',
        autoDismiss: true,
      });
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      if (server) await axios.put(`${API}/${server.id}`, draft);
      else await axios.post(API, draft);
      onSaved();
    } catch {
      addToast('Could not save the Chaptarr server.', {
        appearance: 'error',
        autoDismiss: true,
      });
    } finally {
      setSaving(false);
    }
  };

  const valid =
    !!draft.hostname &&
    !!draft.apiKey &&
    !!draft.qualityProfileId &&
    !!draft.metadataProfileId &&
    !!draft.rootFolderPath;

  return (
    <Transition
      as="div"
      appear
      show
      enter="transition-opacity ease-in-out duration-300"
      enterFrom="opacity-0"
      enterTo="opacity-100"
    >
      <Modal
        title={server ? 'Edit Chaptarr Server' : 'Add Chaptarr Server'}
        onCancel={onClose}
        okText={saving ? 'Saving…' : server ? 'Save Changes' : 'Add Server'}
        okButtonType="primary"
        okDisabled={!valid || saving || (!server && !test)}
        onOk={save}
        secondaryText={testing ? 'Testing…' : 'Test'}
        secondaryButtonType="warning"
        secondaryDisabled={testing || !draft.hostname || !draft.apiKey}
        onSecondary={runTest}
      >
        <Row label="Server Name">
          <input
            type="text"
            value={draft.name}
            onChange={(e) => set('name', e.target.value)}
          />
        </Row>
        <Row label="Hostname or IP Address">
          <input
            type="text"
            value={draft.hostname}
            placeholder="chaptarr.chaptarr.svc.cluster.local"
            onChange={(e) => set('hostname', e.target.value)}
          />
        </Row>
        <Row label="Port">
          <input
            type="number"
            className="short"
            value={draft.port}
            onChange={(e) => set('port', Number(e.target.value))}
          />
        </Row>
        <Row label="Use SSL">
          <input
            type="checkbox"
            checked={draft.useSsl}
            onChange={(e) => set('useSsl', e.target.checked)}
          />
        </Row>
        <Row label="API Key">
          <input
            type="password"
            autoComplete="off"
            value={draft.apiKey}
            onChange={(e) => set('apiKey', e.target.value)}
          />
        </Row>
        <Row label="URL Base">
          <input
            type="text"
            value={draft.baseUrl ?? ''}
            onChange={(e) => set('baseUrl', e.target.value)}
          />
        </Row>
        <Row label="Quality Profile" tip="Test the connection to load profiles">
          <select
            value={draft.qualityProfileId}
            disabled={!test}
            onChange={(e) => set('qualityProfileId', Number(e.target.value))}
          >
            {!test && draft.qualityProfileId > 0 && (
              <option value={draft.qualityProfileId}>
                Profile {draft.qualityProfileId}
              </option>
            )}
            {test?.qualityProfiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Metadata Profile">
          <select
            value={draft.metadataProfileId}
            disabled={!test}
            onChange={(e) => set('metadataProfileId', Number(e.target.value))}
          >
            {!test && draft.metadataProfileId > 0 && (
              <option value={draft.metadataProfileId}>
                Profile {draft.metadataProfileId}
              </option>
            )}
            {test?.metadataProfiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Root Folder">
          <select
            value={draft.rootFolderPath}
            disabled={!test}
            onChange={(e) => set('rootFolderPath', e.target.value)}
          >
            {!test && draft.rootFolderPath && (
              <option value={draft.rootFolderPath}>
                {draft.rootFolderPath}
              </option>
            )}
            {test?.rootFolders.map((f) => (
              <option key={f.id} value={f.path}>
                {f.path}
              </option>
            ))}
          </select>
        </Row>
        <Row label="External URL" tip="Used for Open in Chaptarr links">
          <input
            type="text"
            value={draft.externalUrl ?? ''}
            placeholder="https://chaptarr.rayflix.tv"
            onChange={(e) => set('externalUrl', e.target.value)}
          />
        </Row>
        <Row
          label="Search on Approve"
          tip="Search indexers as soon as a request is approved"
        >
          <input
            type="checkbox"
            checked={draft.searchOnAdd}
            onChange={(e) => set('searchOnAdd', e.target.checked)}
          />
        </Row>
        <Row
          label="Enable Scan"
          tip="Chaptarr Scan marks downloaded books available"
        >
          <input
            type="checkbox"
            checked={draft.syncEnabled}
            onChange={(e) => set('syncEnabled', e.target.checked)}
          />
        </Row>
      </Modal>
    </Transition>
  );
};

/** Settings → Services section for Chaptarr (audiobooks). */
const ChaptarrSettings = () => {
  const { data, error, mutate } = useSWR<Server[]>(API);
  const { data: usage } = useSWR<{ count: number; limit: number }>(
    '/api/v1/audiobook/usage'
  );
  const [editing, setEditing] = useState<{ server?: Server } | null>(null);

  const remove = async (server: Server) => {
    if (!window.confirm(`Delete ${server.name}?`)) return;
    await axios.delete(`${API}/${server.id}`);
    mutate();
  };

  return (
    <>
      {editing && (
        <ChaptarrModal
          server={editing.server}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            mutate();
          }}
        />
      )}
      <div className="mb-6 mt-10">
        <h3 className="heading">Chaptarr Settings</h3>
        <p className="description">
          Configure Chaptarr for audiobook requests. Approved audiobook requests
          are added to the default server.
          {usage && (
            <span className="block">
              Hardcover API today: {usage.count} of {usage.limit} calls.
            </span>
          )}
        </p>
      </div>
      <div className="section">
        {!data && !error && <LoadingSpinner />}
        {data && (
          <ul className="grid max-w-6xl grid-cols-1 gap-6 lg:grid-cols-2 xl:grid-cols-3">
            {data.map((server) => {
              const internal = `${server.useSsl ? 'https' : 'http'}://${server.hostname}:${server.port}${server.baseUrl ?? ''}`;
              return (
                <li
                  key={`chaptarr-${server.id}`}
                  className="col-span-1 rounded-lg bg-gray-800 shadow ring-1 ring-gray-500"
                >
                  <div className="flex w-full items-center justify-between space-x-6 p-6">
                    <div className="flex-1 truncate">
                      <div className="mb-2 flex items-center space-x-2">
                        <h3 className="truncate font-medium leading-5 text-white">
                          <a
                            href={server.externalUrl || internal}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:underline"
                          >
                            {server.name}
                          </a>
                        </h3>
                        {server.isDefault && <Badge>Default</Badge>}
                        {server.useSsl && (
                          <Badge badgeType="success">SSL</Badge>
                        )}
                      </div>
                      <p className="mt-1 truncate text-sm leading-5 text-gray-300">
                        <span className="mr-2 font-bold">Address</span>
                        {internal}
                      </p>
                      <p className="mt-1 truncate text-sm leading-5 text-gray-300">
                        <span className="mr-2 font-bold">Root Folder</span>
                        {server.rootFolderPath}
                      </p>
                    </div>
                    <BookOpenIcon className="h-10 w-10 flex-shrink-0 text-amber-500 opacity-60" />
                  </div>
                  <div className="border-t border-gray-500">
                    <div className="-mt-px flex">
                      <div className="flex w-0 flex-1 border-r border-gray-500">
                        <button
                          onClick={() => setEditing({ server })}
                          className="relative -mr-px inline-flex w-0 flex-1 items-center justify-center rounded-bl-lg border border-transparent py-4 text-sm font-medium leading-5 text-gray-200 transition hover:text-white"
                        >
                          <PencilIcon className="mr-2 h-5 w-5" />
                          <span>Edit</span>
                        </button>
                      </div>
                      <div className="-ml-px flex w-0 flex-1">
                        <button
                          onClick={() => remove(server)}
                          className="relative inline-flex w-0 flex-1 items-center justify-center rounded-br-lg border border-transparent py-4 text-sm font-medium leading-5 text-gray-200 transition hover:text-white"
                        >
                          <TrashIcon className="mr-2 h-5 w-5" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
            {data.length === 0 && (
              <li className="col-span-1 h-32 rounded-lg border-2 border-dashed border-gray-400 shadow sm:h-44">
                <div className="flex h-full w-full items-center justify-center">
                  <Button buttonType="ghost" onClick={() => setEditing({})}>
                    <PlusIcon />
                    <span>Add Chaptarr Server</span>
                  </Button>
                </div>
              </li>
            )}
          </ul>
        )}
      </div>
    </>
  );
};

export default ChaptarrSettings;
