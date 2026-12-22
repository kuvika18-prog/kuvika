import { zodResolver } from "@hookform/resolvers/zod";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Building2, Calculator, Loader2 } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { AuthLayout } from "@/components/auth/auth-layout";
import { Field } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BUSINESS_TYPES, PROVINCES } from "@/data/mock/banks";
import { useRedirectSignedIn } from "@/hooks/use-redirect-signed-in";
import { cn } from "@/lib/utils";
import { authService } from "@/services";
import { appStore } from "@/state/app-store";
import type { UserRole } from "@/types";

export const Route = createFileRoute("/register")({
  validateSearch: z.object({ perfil: z.enum(["empresa", "contabilista"]).optional() }),
  head: () => ({
    meta: [
      { title: "Criar conta — Kuvika" },
      { name: "description", content: "Crie a sua conta Kuvika como empresa ou como contabilista." },
      { property: "og:title", content: "Criar conta — Kuvika" },
      { property: "og:description", content: "Crie a sua conta Kuvika como empresa ou como contabilista." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RegisterPage,
});

const schema = z
  .object({
    role: z.enum(["empresa", "contabilista"]),
    fullName: z.string().trim().min(3, "Indique o nome completo.").max(100),
    email: z.string().trim().email("Indique um email válido."),
    phone: z.string().trim().regex(/^\+?[\d\s]{9,16}$/, "Indique um telefone válido."),
    password: z.string().min(8, "Use pelo menos 8 caracteres.").max(72),
    confirmPassword: z.string(),
    companyName: z.string().trim().max(100),
    nif: z.string().trim(),
    province: z.string(),
    businessType: z.string(),
    professionalName: z.string().trim().max(100),
    professionalPhone: z.string().trim(),
    office: z.string().trim().max(100),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (v.password !== v.confirmPassword) issue("confirmPassword", "As palavras-passe não coincidem.");
    if (v.role === "empresa") {
      if (v.companyName.length < 2) issue("companyName", "Indique o nome da empresa.");
      if (v.nif && !/^\d{10}$/.test(v.nif)) issue("nif", "Se indicar o NIF, este deve ter 10 dígitos.");
      if (!v.province) issue("province", "Selecione a província.");
      if (!v.businessType) issue("businessType", "Selecione o tipo de negócio.");
    } else {
      if (v.professionalName.length < 3) issue("professionalName", "Indique o nome profissional.");
      if (!/^\+?[\d\s]{9,16}$/.test(v.professionalPhone)) issue("professionalPhone", "Indique um telefone válido.");
    }
  });
type FormValues = z.infer<typeof schema>;

const ROLES: { value: FormValues["role"]; title: string; description: string; icon: typeof Building2 }[] = [
  { value: "empresa", title: "Sou Empresa (Loja/Serviço)", description: "Recebo pagamentos dos meus clientes.", icon: Building2 },
  { value: "contabilista", title: "Sou Contabilista", description: "Acompanho as contas dos meus clientes.", icon: Calculator },
];

function RegisterPage() {
  useRedirectSignedIn();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const forcedRole = search.perfil;
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      role: forcedRole ?? "empresa",
      fullName: "",
      email: "",
      phone: "",
      password: "",
      confirmPassword: "",
      companyName: "",
      nif: "",
      province: "",
      businessType: "",
      professionalName: "",
      professionalPhone: "",
      office: "",
    },
  });
  const { errors, isSubmitting } = form.formState;
  const role = form.watch("role");

  const onSubmit = form.handleSubmit(async (v) => {
    try {
      await authService.register({
        fullName: v.fullName,
        email: v.email,
        phone: v.phone,
        password: v.password,
        role: v.role,
        ...(v.role === "empresa"
          ? { company: { tradeName: v.companyName, nif: v.nif, province: v.province, sector: v.businessType } }
          : { accountant: { professionalName: v.professionalName, phone: v.professionalPhone, office: v.office } }),
      });
      if (appStore.getState().session) {
        toast.success("Conta criada e sessão iniciada.");
        void navigate({ to: v.role === "empresa" ? "/app/dashboard" : "/accountant" });
      } else {
        toast.success(v.role === "contabilista" ? "Conta de contabilista criada. Confirme o seu e-mail; depois entre para activar o Gabinete Pro." : "Conta criada. Confirme o seu email antes de iniciar sessão.");
        void navigate({ to: "/login" });
      }
    } catch (error) {
      form.setError("root", {
        message: error instanceof Error ? error.message : "Não foi possível criar a conta.",
      });
    }
  });

  return (
    <AuthLayout>
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">{forcedRole === "contabilista" ? "Criar conta de contabilista" : "Criar conta"}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{forcedRole === "contabilista" ? "Crie o seu acesso profissional. Depois de confirmar o e-mail, poderá activar o Gabinete Pro por 20.000 Kz/mês." : "Escolha o seu perfil e preencha os seus dados."}</p>

      <form onSubmit={(e) => void onSubmit(e)} className="mt-6 space-y-4" noValidate>
        {!forcedRole && <fieldset>
          <legend className="text-sm font-medium text-foreground">Perfil</legend>
          <div className="mt-2 grid gap-3 sm:grid-cols-2" role="radiogroup">
            {ROLES.map((r) => {
              const selected = role === r.value;
              return (
                <button
                  key={r.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => form.setValue("role", r.value, { shouldValidate: form.formState.isSubmitted })}
                  className={cn(
                    "rounded-xl border bg-card p-4 text-left transition-colors hover:border-foreground/40",
                    selected && "border-primary ring-1 ring-primary",
                  )}
                >
                  <r.icon className={cn("size-5", selected ? "text-success" : "text-muted-foreground")} aria-hidden />
                  <p className="mt-2 text-sm font-semibold text-foreground">{r.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{r.description}</p>
                </button>
              );
            })}
          </div>
        </fieldset>}

        <Field label="Nome completo" htmlFor="fullName" error={errors.fullName?.message}>
          <Input id="fullName" autoComplete="name" {...form.register("fullName")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email" htmlFor="email" error={errors.email?.message}>
            <Input id="email" type="email" autoComplete="email" {...form.register("email")} />
          </Field>
          <Field label="Número de telefone" htmlFor="phone" error={errors.phone?.message}>
            <Input id="phone" type="tel" placeholder="+244 9XX XXX XXX" {...form.register("phone")} />
          </Field>
          <Field label="Palavra-passe" htmlFor="password" error={errors.password?.message}>
            <Input id="password" type="password" autoComplete="new-password" {...form.register("password")} />
          </Field>
          <Field label="Confirmar palavra-passe" htmlFor="confirmPassword" error={errors.confirmPassword?.message}>
            <Input id="confirmPassword" type="password" autoComplete="new-password" {...form.register("confirmPassword")} />
          </Field>
        </div>

        {role === "empresa" ? (
          <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
            <Field label="Nome da empresa" htmlFor="companyName" error={errors.companyName?.message}>
              <Input id="companyName" {...form.register("companyName")} />
            </Field>
            <Field label="NIF (opcional)" htmlFor="nif" error={errors.nif?.message}>
              <Input id="nif" inputMode="numeric" placeholder="Pode preencher mais tarde" maxLength={10} {...form.register("nif")} />
            </Field>
            <Field label="Província" htmlFor="province" error={errors.province?.message}>
              <Controller
                control={form.control}
                name="province"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="province">
                      <SelectValue placeholder="Selecionar" />
                    </SelectTrigger>
                    <SelectContent>
                      {PROVINCES.map((p) => (
                        <SelectItem key={p} value={p}>
                          {p}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            <Field label="Tipo de negócio" htmlFor="businessType" error={errors.businessType?.message}>
              <Controller
                control={form.control}
                name="businessType"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="businessType">
                      <SelectValue placeholder="Selecionar" />
                    </SelectTrigger>
                    <SelectContent>
                      {BUSINESS_TYPES.map((p) => (
                        <SelectItem key={p} value={p}>
                          {p}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
          </div>
        ) : (
          <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
            <Field label="Nome profissional" htmlFor="professionalName" error={errors.professionalName?.message}>
              <Input id="professionalName" {...form.register("professionalName")} />
            </Field>
            <Field label="Número de telefone" htmlFor="professionalPhone" error={errors.professionalPhone?.message}>
              <Input id="professionalPhone" type="tel" {...form.register("professionalPhone")} />
            </Field>
            <Field
              label="Escritório de contabilidade (opcional)"
              htmlFor="office"
              error={errors.office?.message}
              className="sm:col-span-2"
            >
              <Input id="office" {...form.register("office")} />
            </Field>
          </div>
        )}

        {errors.root?.message && (
          <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-strong" role="alert">
            {errors.root.message}
          </p>
        )}

        <Button type="submit" className="h-10 w-full" disabled={isSubmitting}>
          {isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden />}
          Criar conta
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        Já tem conta?{" "}
        <Link to="/login" className="font-medium text-foreground underline-offset-4 hover:underline">
          Iniciar sessão
        </Link>
      </p>
    </AuthLayout>
  );
}
