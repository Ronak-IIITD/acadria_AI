import { useEffect, useId, useRef, useState } from 'react';
import { companionChangeEvent, companionVisible } from '../../lib/companionPreference';

/** Original pixel-cut orange tabby, grounded in the field's foreground. */
const FieldCat = () => {
  const [visible, setVisible] = useState(companionVisible);
  const [awake, setAwake] = useState(false);
  const [paused, setPaused] = useState(false);
  const catRef = useRef<HTMLButtonElement>(null);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const statusId = useId();

  useEffect(() => {
    const sync = () => setVisible(companionVisible());
    window.addEventListener(companionChangeEvent, sync);
    return () => {
      window.removeEventListener(companionChangeEvent, sync);
      clearTimeout(settle.current);
    };
  }, []);

  useEffect(() => {
    const button = catRef.current;
    if (!button || !visible || typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver(([entry]) => setPaused(!entry.isIntersecting));
    observer.observe(button);
    return () => observer.disconnect();
  }, [visible]);

  if (!visible) return null;

  const wake = () => {
    clearTimeout(settle.current);
    setAwake(true);
    settle.current = setTimeout(() => setAwake(false), 1600);
  };

  return (
    <button
      ref={catRef}
      type="button"
      className={`field-cat${awake ? ' is-awake' : ''}${paused ? ' is-paused' : ''}`}
      aria-label="Wake the cat"
      aria-describedby={statusId}
      onClick={wake}
      onPointerEnter={wake}
      onFocus={wake}
    >
      <span className="field-cat-shadow" aria-hidden="true" />
      <svg viewBox="0 0 112 112" aria-hidden="true" focusable="false">
        <g className="cat-tail">
          <path d="M70 88C88 95 98 80 91 65C88 58 91 53 97 57C105 70 102 101 74 101Z" fill="#DE9146" stroke="#8A4F28" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M91 67L96 65M94 77L100 76M87 91L93 94" stroke="#9E592C" strokeWidth="3" strokeLinecap="square" />
        </g>
        <g className="cat-torso">
          <path d="M25 88Q23 68 40 60L67 59Q83 68 82 88Q82 97 72 97L36 97Q25 97 25 88Z" fill="#E19A50" stroke="#8A4F28" strokeWidth="2.5" />
          <path d="M41 63Q51 71 62 63L65 80Q52 90 40 80Z" fill="#F3D5A6" />
          <path d="M31 69L42 73M29 79L41 82M28 88L39 89" stroke="#A45B2D" strokeWidth="3" />
          <path d="M35 97V89M43 97V90" stroke="#8A4F28" strokeWidth="2.5" />
        </g>
        <g className="cat-head">
          <g className="cat-ear cat-ear-left">
            <path d="M32 45L29 22L47 35Z" fill="#DE9146" stroke="#8A4F28" strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M34 39L33 29L42 35Z" fill="#E8B5A2" />
          </g>
          <g className="cat-ear cat-ear-right">
            <path d="M60 35L76 21L75 45Z" fill="#DE9146" stroke="#8A4F28" strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M64 35L73 28L72 38Z" fill="#E8B5A2" />
          </g>
          <path d="M27 45Q33 31 51 31Q70 31 78 45Q82 60 64 65Q50 70 35 63Q25 57 27 45Z" fill="#E5A057" stroke="#8A4F28" strokeWidth="2.5" />
          <path d="M45 32L46 40M51 31V41M57 32L56 40" stroke="#9E592C" strokeWidth="3" />
          <path d="M30 55L37 57M29 60L35 62M70 57L77 55M71 62L77 60" stroke="#F3D5A6" strokeWidth="2.5" />
          <g className="cat-eyes">
            <path d="M37 49Q41 46 45 49Q41 52 37 49Z" fill="#172E24" />
            <path d="M56 49Q60 46 64 49Q60 52 56 49Z" fill="#172E24" />
            <rect x="39" y="48" width="2" height="2" fill="#F7F6EF" />
            <rect x="58" y="48" width="2" height="2" fill="#F7F6EF" />
          </g>
          <path d="M48 55L53 55L50.5 58Z" fill="#A46358" />
          <path d="M50 58Q50 62 45 61M50 58Q51 62 56 61" fill="none" stroke="#8A4F28" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M34 58L24 56M34 60L25 62M67 58L78 56M67 60L77 62" stroke="#5B4A3A" strokeWidth="1.2" />
        </g>
        <g className="cat-grass">
          <rect x="22" y="99" width="3" height="8" fill="#172E24" />
          <rect x="27" y="102" width="2" height="6" fill="#4E663E" />
          <rect x="76" y="100" width="3" height="7" fill="#172E24" />
          <rect x="82" y="102" width="2" height="5" fill="#4E663E" />
          <rect x="52" y="103" width="3" height="5" fill="#DEAA72" />
        </g>
      </svg>
      <span id={statusId} className="sr-only" role="status">
        {awake ? 'The cat looks up, stretches, and settles again.' : ''}
      </span>
    </button>
  );
};

export default FieldCat;
