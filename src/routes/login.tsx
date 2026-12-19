import { zodResolver } from "@hookform/resolvers/zod";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { AuthLayout } from "@/components/auth/auth-layout";
import { DemoNotice, Field } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRedirectSignedIn } from "@/hooks/use-redirect-signed-in";
import { authService } from "@/services";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Entrar — Kuvika" },
      { name: "description", content: "Aceda ao painel Kuvika da sua empresa ou ao portal do contabilista." },
      { property: "og:title", content: "Entrar — Kuvika" },
      { property: "og:description", content: "Aceda ao painel Kuvika da sua empresa ou ao portal do contabilista." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LoginPage,
});

const schema = z.object({
  email: z.string().trim().email("Indique um email válido."),
  password: z.string().min(6, "A palavra-passe tem pelo menos 6 caracteres."),
});
type FormValues = z.infer<typeof schema>;

function LoginPage() {
  useRedirectSignedIn();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", password: "" },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const user = await authService.login(values);
      toast.success(`Bem-vindo, ${user.fullName}`);
      void navigate({ to: user.roles[0] === "contabilista" ? "/accountant/companies" : "/app/dashboard" });
    } catch (error) {
      form.setError("root", {
        message: error instanceof Error ? error.message : "Não foi possível iniciar sessão.",
      });
    }
  });

  const fillDemo = (email: string) => {
    form.reset({ email, password: "demo1234" });
  };

  return (
    <AuthLayout>
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">Iniciar sessão</h1>
      <p className="mt-1 text-sm text-muted-foreground">Aceda à sua conta Kuvika.</p>

      <form onSubmit={(e) => void onSubmit(e)} className="mt-8 space-y-4" noValidate>
        <Field label="Email" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" placeholder="nome@empresa.ao" {...form.register("email")} />
        </Field>
        <Field label="Palavra-passe" htmlFor="password" error={errors.password?.message}>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              className="pr-10"
              {...form.register("password")}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted-foreground hover:text-foreground"
              aria-label={showPassword ? "Ocultar palavra-passe" : "Mostrar palavra-passe"}
            >
              {showPassword ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
            </button>
          </div>
        </Field>

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Checkbox id="remember" checked={remember} onCheckedChange={(v) => setRemember(v === true)} />
            <Label htmlFor="remember" className="cursor-pointer text-sm font-normal">
              Lembrar-me
            </Label>
          </div>
          <button
            type="button"
            className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
            onClick={() => setForgotOpen(true)}
          >
            Esqueceu-se da palavra-passe?
          </button>
        </div>

        {errors.root?.message && (
          <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-strong" role="alert">
            {errors.root.message}
          </p>
        )}

        <Button type="submit" className="h-10 w-full" disabled={isSubmitting}>
          {isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden />}
          Entrar
        </Button>
      </form>

      <div className="mt-6 rounded-xl border bg-card p-4">
        <p className="text-sm font-medium text-foreground">Contas de demonstração</p>
        <p className="mt-0.5 text-xs text-muted-foreground">Preenche o formulário com um perfil de exemplo.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <Button type="button" variant="outline" size="sm" onClick={() => fillDemo("empresa@kuvika.ao")}>
            Empresa
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => fillDemo("contabilista@kuvika.ao")}>
            Contabilista
          </Button>
        </div>
      </div>

      <DemoNotice className="mt-4">
        Ambiente de demonstração: a autenticação é simulada e nenhuma palavra-passe é guardada.
      </DemoNotice>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        Ainda não tem conta?{" "}
        <Link to="/register" className="font-medium text-foreground underline-offset-4 hover:underline">
          Criar conta
        </Link>
      </p>

      <Dialog open={forgotOpen} onOpenChange={setForgotOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Recuperar palavra-passe</DialogTitle>
            <DialogDescription>
              Indique o email da sua conta. Nesta demonstração não é enviado nenhum email.
            </DialogDescription>
          </DialogHeader>
          <Field label="Email" htmlFor="forgot-email">
            <Input id="forgot-email" type="email" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setForgotOpen(false)}>
              Cancelar
            </Button>
            <Button
              disabled={!/^\S+@\S+\.\S+$/.test(forgotEmail)}
              onClick={() => {
                setForgotOpen(false);
                toast.success("Pedido de recuperação registado (simulado)");
              }}
            >
              Enviar instruções
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AuthLayout>
  );
}
