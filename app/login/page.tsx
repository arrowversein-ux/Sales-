import LoginForm from "./LoginForm";

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,#1b1640_0%,#070a14_60%)] px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-3">
          <img src="/logo.svg" alt="" className="h-10 w-10" />
          <div>
            <div className="text-lg font-semibold text-white">ArrowVerse</div>
            <div className="text-xs text-muted">AI Sales Department</div>
          </div>
        </div>
        <LoginForm />
      </div>
    </main>
  );
}
