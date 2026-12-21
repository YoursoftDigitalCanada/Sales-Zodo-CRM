// src/components/Layout.tsx
import { Outlet } from "react-router-dom";

export default function Layout() {

  return (
    <div className="min-h-full">
      {/* The workspace shell already provides the page's <main>; this wrapper must not add a
          second one or clip sticky headers and popovers with overflow-hidden. */}
      <div className="flex min-h-full flex-1 flex-col">
        <div className="flex-1">
          <Outlet />
        </div>
      </div>
    </div>
  );
}