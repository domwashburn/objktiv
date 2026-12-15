import s from "./Wordmark.module.scss";

export function Wordmark() {
  return (
    <b className={s.name}>
      Objectify <small className={s.chip}>Beta</small>
    </b>
  );
}
