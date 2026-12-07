import type { ReactNode } from "react";
import type { Load } from "../hooks";
import { ErrorState } from "./EmptyState";

/** Render each state of loaded data. The switch is exhaustive, so a new state can't be forgotten. */
export function Loaded<T>({
  load,
  loading,
  notFound,
  onRetry,
  children,
}: {
  load: Load<T>;
  loading: ReactNode;
  notFound?: ReactNode;
  onRetry: () => void;
  children: (data: T) => ReactNode;
}) {
  switch (load.state) {
    case "loading":
      return loading;
    case "notFound":
      return notFound ?? <ErrorState message="This couldn't be found." onRetry={onRetry} />;
    case "error":
      return <ErrorState message={load.message} onRetry={onRetry} />;
    case "ready":
      return children(load.data);
  }
}
