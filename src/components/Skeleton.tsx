export function Skeleton({label = 'Loading page', rows = 3}: {label?:string; rows?:number}) {
  return <div className="edu-skeleton" role="status" aria-label={label}>
    {Array.from({length: rows}, (_,i) => <span key={i} aria-hidden="true" />)}
  </div>
}
