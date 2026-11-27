import type { DocumentItem } from './types'
export const sampleDocuments: DocumentItem[] = [
  { id:'1', name:'Introduction to Machine Learning.pdf', size:'2.4 MB', status:'Ready', date:'Today' },
  { id:'2', name:'Data Structures — Unit 2.pdf', size:'1.8 MB', status:'Ready', date:'Yesterday' },
  { id:'3', name:'Linear Algebra Notes.pdf', size:'3.1 MB', status:'Processing', date:'Nov 24, 2026' }
]
export const navItems = [
  { label:'Dashboard', path:'/dashboard', icon:'LayoutDashboard' },
  { label:'My Documents', path:'/documents', icon:'Files' },
  { label:'AI Chat', path:'/chat', icon:'MessageCircle' },
  { label:'Summarizer', path:'/summarizer', icon:'FileText' },
  { label:'Quiz Generator', path:'/quiz-generator', icon:'ListChecks' },
  { label:'Study Notes', path:'/study-notes', icon:'NotebookPen' },
  { label:'History', path:'/history', icon:'History' },
  { label:'Settings', path:'/settings', icon:'Settings' }
]
