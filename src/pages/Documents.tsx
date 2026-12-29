
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

import {
  Search,
  SlidersHorizontal,
  FilePlus2,
  FileText,
} from 'lucide-react';

import { useNavigate } from 'react-router-dom';
import { Card, EmptyState, Notice, PageHeader } from '../components/ui';
import { DocumentRow, UploadPanel } from '../components/Upload';
import { supabase } from '../lib/supabase';
import { useAuth } from './AuthContext';
import type { DocumentItem } from '../types';

type DocumentContextType = {
  docs: DocumentItem[];
  add: (files: File[]) => Promise<void>;
  remove: (id: string) => Promise<void>;
  uploading: boolean;
  loading: boolean;
  error: string;
};

const Ctx = createContext<DocumentContextType | undefined>(undefined);

function formatSize(bytes: number) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatDate(date: string) {
  return new Date(date).toLocaleDateString();
}

export function DocumentProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { user } = useAuth();

  const [docs, setDocs] = useState<DocumentItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Load the logged-in user's documents
  useEffect(() => {
    let active = true;

    async function loadDocuments() {
      if (!supabase || !user) {
        setDocs([]);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError('');

      const { data, error: fetchError } = await supabase
        .from('documents')
        .select('id, file_name, storage_path, size_bytes, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (!active) return;

      if (fetchError) {
        setError(fetchError.message);
        setDocs([]);
      } else {
        setDocs(
          (data ?? []).map(item => ({
            id: item.id,
            name: item.file_name,
            size: formatSize(Number(item.size_bytes ?? 0)),
            status: 'Ready' as const,
            date: formatDate(item.created_at),
            storagePath: item.storage_path ?? undefined,
          }))
        );
      }

      setLoading(false);
    }

    void loadDocuments();

    return () => {
      active = false;
    };
  }, [user?.id]);

  // Upload files to Supabase Storage and save their details
  async function add(files: File[]) {
    if (!supabase || !user) {
      setError('Please log in before uploading documents.');
      return;
    }

    setUploading(true);
    setError('');

    try {
      for (const file of files) {
        const fileId = crypto.randomUUID();
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const storagePath = `${user.id}/${fileId}-${safeName}`;

        const { error: uploadError } = await supabase.storage
          .from('study-documents')
          .upload(storagePath, file, {
            contentType: 'application/pdf',
            upsert: false,
          });

        if (uploadError) {
          throw new Error(`Upload failed for ${file.name}: ${uploadError.message}`);
        }

        const { data, error: insertError } = await supabase
          .from('documents')
          .insert({
            user_id: user.id,
            file_name: file.name,
            storage_path: storagePath,
            mime_type: 'application/pdf',
            size_bytes: file.size,
          })
          .select('id, file_name, storage_path, size_bytes, created_at')
          .single();

        if (insertError) {
          await supabase.storage
            .from('study-documents')
            .remove([storagePath]);

          throw new Error(`Database save failed: ${insertError.message}`);
        }

        const newDocument: DocumentItem = {
          id: data.id,
          name: data.file_name,
          size: formatSize(Number(data.size_bytes)),
          status: 'Ready',
          date: formatDate(data.created_at),
          storagePath: data.storage_path,
        };

        setDocs(previous => [newDocument, ...previous]);
      }
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : 'Something went wrong while uploading.'
      );
    } finally {
      setUploading(false);
    }
  }

  // Delete the file and its database record
  async function remove(id: string) {
    if (!supabase || !user) return;

    const document = docs.find(item => item.id === id);
    if (!document) return;

    setError('');

    if (document.storagePath) {
      const { error: storageError } = await supabase.storage
        .from('study-documents')
        .remove([document.storagePath]);

      if (storageError) {
        setError(`File deletion failed: ${storageError.message}`);
        return;
      }
    }

    const { error: deleteError } = await supabase
      .from('documents')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (deleteError) {
      setError(`Database deletion failed: ${deleteError.message}`);
      return;
    }

    setDocs(previous => previous.filter(item => item.id !== id));
  }

  return (
    <Ctx.Provider
      value={{
        docs,
        add,
        remove,
        uploading,
        loading,
        error,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useDocuments() {
  const context = useContext(Ctx);

  if (!context) {
    throw new Error('useDocuments must be used inside DocumentProvider');
  }

  return context;
}

export default function Documents() {
  const {
    docs,
    add,
    remove,
    uploading,
    loading,
    error,
  } = useDocuments();

  const [query, setQuery] = useState('');
  const nav = useNavigate();

  const filtered = docs.filter(document =>
    document.name.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <>
      <PageHeader
        eyebrow="YOUR STUDY LIBRARY"
        title="My documents"
        description="All your learning materials, organized in one place."
      />

      <div className="documents-layout">
        <Card>
          <div className="card-heading">
            <div>
              <h3>Add new material</h3>
              <p>Upload course notes, textbooks or lecture PDFs.</p>
            </div>
            <FilePlus2 className="muted-icon" />
          </div>

          <UploadPanel onAdd={add} uploading={uploading} />

          {error && <Notice>{error}</Notice>}
        </Card>

        <Card>
          <div className="card-heading">
            <div>
              <h3>
                Your library{' '}
                <span className="count-badge">{docs.length}</span>
              </h3>
              <p>Manage and explore your uploaded files.</p>
            </div>

            <button className="icon-btn" type="button">
              <SlidersHorizontal size={17} />
            </button>
          </div>

          <div className="search-box">
            <Search size={17} />
            <input
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Search documents..."
            />
          </div>

          {loading ? (
            <p>Loading your documents...</p>
          ) : filtered.length > 0 ? (
            filtered.map(document => (
              <div className="doc-list-item" key={document.id}>
                <DocumentRow
                  doc={document}
                  onRemove={() => {
                    const confirmed = window.confirm(
                      `Delete "${document.name}"?`
                    );

                    if (confirmed) {
                      void remove(document.id);
                    }
                  }}
                />

                <div className="doc-actions">
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => nav('/chat', { state: { documentId: document.id } })}
                  >
                    Ask AI
                  </button>

                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => nav('/summarizer')}
                  >
                    Summarize
                  </button>
                </div>
              </div>
            ))
          ) : (
            <EmptyState
              icon={FileText}
              title={
                query ? 'No matching documents' : 'No documents uploaded yet'
              }
              description="Upload a PDF to get started with your study library."
            />
          )}
        </Card>
      </div>
    </>
  );
}
