/** An email address that breaks after the @ when it has to, not in the middle of a word. */
export default function Email({ value }: { value: string }) {
  const at = value.indexOf("@") + 1;
  return at > 0 ? (
    <>
      {value.slice(0, at)}
      <wbr />
      {value.slice(at)}
    </>
  ) : (
    <>{value}</>
  );
}
