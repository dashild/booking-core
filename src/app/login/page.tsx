import Link from "next/link";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@dashild/admin/ui/card";

import { LoginForm } from "../../components/dashild/login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; activada?: string }>;
}) {
  const { next, activada } = await searchParams;

  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <h1 className="font-heading text-base leading-snug font-medium">Iniciar sesión</h1>
          <CardDescription>
            Accede con tu correo electrónico y contraseña.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {activada === "1" ? (
            <p
              role="status"
              className="mb-4 rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm"
            >
              Cuenta activada. Ya puedes iniciar sesión.
            </p>
          ) : null}
          <LoginForm next={next} />
          <p className="mt-4 text-center text-xs text-muted-foreground">
            ¿Eres cliente?{" "}
            <Link href="/cuenta/login" className="inline-flex min-h-11 items-center underline underline-offset-4">
              Accede a tu cuenta
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
