import {lazy, memo, Suspense} from 'react';

const FormattedAnswer = lazy(() => import('./FormattedAnswer'));

export default memo(function StudyAnswer({content}:{content:string}) {
  return <Suspense fallback={<div role="status">Formatting answer…</div>}>
    <FormattedAnswer content={content}/>
  </Suspense>;
});
