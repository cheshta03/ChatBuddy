export interface NoteItem {
  id: string;
  title: string;
  content: string;
  createdAt: string;
}

export interface SourceSnippet {
  noteTitle: string;
  text: string;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  time: string;
  sources?: SourceSnippet[];
  error?: string;
}
