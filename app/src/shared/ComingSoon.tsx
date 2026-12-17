/** 아직 만들지 않은 화면의 빈자리. 담당 작업이 자기 컴포넌트로 바꾸면 쓰는 곳이 없어진다 */
export function ComingSoon({ title }: { title: string }) {
  return (
    <div className="coming-soon">
      <h1>{title}</h1>
      <p>준비 중이에요.</p>
    </div>
  );
}
