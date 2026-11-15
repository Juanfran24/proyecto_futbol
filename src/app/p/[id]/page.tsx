import { MatchScreen } from '@/components/client';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Los enlaces anteriores con ?grupo=... siguen abriendo la misma inscripción unificada.
  return <MatchScreen key={id} id={id} />;
}
