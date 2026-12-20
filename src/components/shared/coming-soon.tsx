import { Hammer } from "lucide-react";
import { EmptyState, PageHeader, Panel } from "./ui-blocks";

/** Página ainda por construir. */
export function ComingSoon({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} />
      <Panel>
        <EmptyState icon={Hammer} title="Página em construção" description="Este módulo ainda não foi construído nesta demonstração." />
      </Panel>
    </>
  );
}
