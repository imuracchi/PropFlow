import AuthPageShell from "@/components/v2/AuthPageShell";

export default function Register() {
  return (
    <AuthPageShell>
      <div className="space-y-4">
        <h1 className="text-xl font-bold">名刺による登録申請をご利用ください</h1>
        <p>新規登録には名刺確認が必要です。以前の登録リンクからは登録できません。</p>
        <a className="text-blue-600 underline" href="/registration-request">名刺を送って登録を申請する</a>
        <p><a className="text-blue-600 underline" href="/">登録済みの方はログイン</a></p>
      </div>
    </AuthPageShell>
  );
}
