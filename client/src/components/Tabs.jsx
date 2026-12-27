import { useId, useRef } from 'react';

/** Standard tab pattern: arrow keys, Home and End move between tabs. */
export default function Tabs({ label, tabs, active, onChange }) {
  const id = useId();
  const list = useRef(null);
  const index = Math.max(0, tabs.findIndex((t) => t.id === active));
  const current = tabs[index];

  const onKeyDown = (event) => {
    const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = (next + tabs.length) % tabs.length;
    onChange(tabs[target].id);
    list.current.children[target].focus();
  };

  return (
    <section className="tabs" aria-label={label}>
      <div role="tablist" aria-label={label} ref={list} onKeyDown={onKeyDown} tabIndex={-1}>
        {tabs.map((tab) => (
          <button
            key={tab.id} type="button" role="tab" id={`${id}-${tab.id}`} aria-controls={`${id}-panel`}
            aria-selected={tab === current} tabIndex={tab === current ? 0 : -1} onClick={() => onChange(tab.id)}
          >{tab.label}</button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${current.id}`} key={current.id}>{current.body}</div>
    </section>
  );
}
