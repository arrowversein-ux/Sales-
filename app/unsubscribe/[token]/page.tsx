import { readUnsubscribeToken } from "@/lib/crypto";
import UnsubscribeButton from "./UnsubscribeButton";

export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const email = readUnsubscribeToken(token);
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="card w-full max-w-md text-center">
        <img src="/logo.svg" alt="" className="mx-auto mb-4 h-10 w-10" />
        {email ? (<><h1 className="text-lg font-semibold text-white">Unsubscribe {email}</h1><p className="mt-2 text-sm text-muted">ArrowVerse won&apos;t send you any more sales emails.</p><div className="mt-5"><UnsubscribeButton token={token} /></div></>)
          : <h1 className="text-lg font-semibold text-white">This unsubscribe link isn&apos;t valid.</h1>}
      </div>
    </main>
  );
}
