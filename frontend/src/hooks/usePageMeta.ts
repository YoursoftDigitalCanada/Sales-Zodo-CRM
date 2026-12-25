import { useEffect } from "react";

export interface PageMeta {
  title: string;
  description: string;
  canonical: string;
}

function setHeadAttribute(selector: string, attribute: string, value: string, create: () => HTMLElement) {
  const existing = document.head.querySelector<HTMLElement>(selector);
  const element = existing ?? document.head.appendChild(create());
  const previous = element.getAttribute(attribute);
  element.setAttribute(attribute, value);

  return () => {
    if (!existing) element.remove();
    else if (previous === null) element.removeAttribute(attribute);
    else element.setAttribute(attribute, previous);
  };
}

/** Sets the title, description and canonical link while mounted. Pass null to leave the head alone. */
export function usePageMeta(meta: PageMeta | null) {
  const { title, description, canonical } = meta ?? {};

  useEffect(() => {
    if (!title || !description || !canonical) return;

    const previousTitle = document.title;
    document.title = title;
    const restoreDescription = setHeadAttribute('meta[name="description"]', "content", description, () =>
      Object.assign(document.createElement("meta"), { name: "description" }),
    );
    const restoreCanonical = setHeadAttribute('link[rel="canonical"]', "href", canonical, () =>
      Object.assign(document.createElement("link"), { rel: "canonical" }),
    );

    return () => {
      document.title = previousTitle;
      restoreDescription();
      restoreCanonical();
    };
  }, [title, description, canonical]);
}
