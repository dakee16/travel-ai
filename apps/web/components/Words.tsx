import { Fragment, type CSSProperties } from "react";

/**
 * Sets a line of text one word at a time, each in its own mask, so headings
 * can rise into place like a departure board settling. Screen readers get the
 * plain sentence.
 */
export function Words({ text, from = 0 }: { text: string; from?: number }) {
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="words">
        {text.split(" ").map((word, i) => (
          <Fragment key={i}>
            <span className="w">
              <span style={{ "--i": from + i } as CSSProperties}>{word}</span>
            </span>{" "}
          </Fragment>
        ))}
      </span>
    </>
  );
}
