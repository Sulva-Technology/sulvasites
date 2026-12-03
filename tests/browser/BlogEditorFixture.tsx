import { useState } from "react";
import { createRoot } from "react-dom/client";
import PostBodyEditor from "../../src/components/blog/PostBodyEditor";

const savedPost = '<h4>About the story</h4><p><a href="/contact">Contact us</a></p><ol start="3"><li>First step</li></ol>'
  + '<figure><img src="https://example.invalid/photo.png" alt="A lake"><figcaption>At the lake</figcaption></figure>';

function Fixture() {
  const [html, setHtml] = useState(savedPost);
  return (
    <>
      <PostBodyEditor siteId="demo" value={html} onChange={setHtml} />
      <output data-testid="saved-output">{html}</output>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<Fixture />);
