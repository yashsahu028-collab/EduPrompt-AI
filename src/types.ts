
export type DocumentItem = {
  id: string;
  name: string;
  size: string;
  status: 'Ready' | 'Processing' | 'Failed';
  date: string;
  storagePath?: string;
};
