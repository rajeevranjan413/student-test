import { LoginForm } from "../_components/LoginForm";

export default function TeacherLoginPage() {
  return (
    <LoginForm
      role="teacher"
      title="Teacher login"
      subtitle="Manage batches, tests, students and results."
    />
  );
}
