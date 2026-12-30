
import { useRef, useState } from 'react';
import { CloudUpload, FileText, X, CheckCircle2 } from 'lucide-react';
import { Button } from './ui';
import type { DocumentItem } from '../types';

type UploadPanelProps = {
  onAdd: (files: File[]) => Promise<void>;
  uploading?: boolean;
};

export function UploadPanel({ onAdd, uploading = false }: UploadPanelProps) {
  const ref = useRef<HTMLInputElement>(null);
  const [pending,setPending] = useState<string[]>([]);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState('');

  async function add(list: FileList | null) {
    if (uploading || !list || list.length === 0) return;

    const files = Array.from(list);
    const valid = files.filter(
      file =>
        file.type === 'application/pdf' ||
        file.name.toLowerCase().endsWith('.pdf')
    );

    if (valid.length !== files.length) {
      setError('Only PDF files are supported.');
    } else {
      setError('');
    }

    if (valid.length > 0) {
      setPending(valid.map(file=>file.name));
      try { await onAdd(valid); } finally { setPending([]); }
    }

    if (ref.current) ref.current.value = '';
  }

  return (
    <div
      className={`upload-zone ${drag ? 'dragging' : ''}`}
      onDragOver={event => {
        event.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={event => {
        event.preventDefault();
        setDrag(false);
        void add(event.dataTransfer.files);
      }}
    >
      <input
        ref={ref}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        hidden
        disabled={uploading}
        onChange={event => void add(event.target.files)}
      />

      <div className="upload-icon">
        <CloudUpload size={25} />
      </div>

      <h3>Drop your study materials here</h3>
      <p>Upload PDF files to organize your learning space.</p>

      <Button
        type="button"
        variant="secondary"
        disabled={uploading}
        onClick={() => ref.current?.click()}
      >
        {uploading ? 'Uploading...' : 'Browse files'}
      </Button>

      <div className="upload-meta">
        PDF files · Multiple files supported
      </div>

      <div className="upload-feedback" role="status">
        {uploading && (pending.length ? pending.map((name,i)=><div key={i}>Uploading · {name}</div>) : 'Uploading documents…')}
      </div>
      {error && <p className="error-text">{error}</p>}
    </div>
  );
}

export function DocumentRow({
  doc,
  onRemove,
}: {
  doc: DocumentItem;
  onRemove?: () => void;
}) {
  return (
    <div className="document-row">
      <div className="file-icon">
        <FileText size={19} />
      </div>

      <div className="file-info">
        <b title={doc.name}>{doc.name}</b>
        <span>
          {doc.size} <i>·</i> {doc.date}
        </span>
      </div>

      <div
        className={`doc-status ${
          doc.status === 'Ready'
            ? 'ready'
            : doc.status === 'Failed'
              ? 'failed'
              : 'processing'
        }`}
      >
        {doc.status === 'Ready' && <CheckCircle2 size={13} />}
        {doc.status}
      </div>

      {onRemove && (
        <button
          className="icon-btn remove-btn"
          onClick={onRemove}
          aria-label="Remove document"
          type="button"
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
}
