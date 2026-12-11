import { LoginForm } from "../_components/LoginForm";

export default function StudentLoginPage() {
  return (
    <LoginForm
      role="student"
      title="Student login"
      subtitle="Tests, homework and your rank — all in one place."
      showRegister
    />
  );
}
