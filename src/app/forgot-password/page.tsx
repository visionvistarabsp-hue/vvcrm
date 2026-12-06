import ForgotPasswordForm from './ForgotPasswordForm';

export const metadata = { title: 'Reset password' };

export default function ForgotPasswordPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
      <ForgotPasswordForm />
    </main>
  );
}
