import type { ReactNode, ButtonHTMLAttributes } from 'react'
import { LoaderCircle, Sparkles } from 'lucide-react'

export function Button({children, variant='primary', className='', ...props}: ButtonHTMLAttributes<HTMLButtonElement> & {variant?:'primary'|'secondary'|'ghost'|'outline'}) {
  return <button className={`btn btn-${variant} ${className}`} {...props}>{children}</button>
}
export function PageHeader({eyebrow,title,description,action}:{eyebrow?:string;title:string;description?:string;action?:ReactNode}) {
  return <div className="page-header"><div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1>{description && <p>{description}</p>}</div>{action}</div>
}
export function Card({children,className=''}:{children:ReactNode;className?:string}) { return <section className={`card ${className}`}>{children}</section> }
export function EmptyState({icon:Icon,title,description,action}:{icon:any;title:string;description:string;action?:ReactNode}) {
  return <div className="empty-state"><div className="empty-icon"><Icon size={23}/></div><h3>{title}</h3><p>{description}</p>{action}</div>
}
export function Notice({children}:{children:ReactNode}) { return <div className="notice"><Sparkles size={16}/><span>{children}</span></div> }
export function Loading({label='Preparing your workspace…'}:{label?:string}) { return <div className="loading"><LoaderCircle className="spin" size={19}/>{label}</div> }
export function Field({label,children}:{label:string;children:ReactNode}) { return <label className="field"><span>{label}</span>{children}</label> }
