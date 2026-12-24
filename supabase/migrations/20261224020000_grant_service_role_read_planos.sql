-- The inbound email webhook uses the service_role client to enforce plan eligibility.
-- Keep this permission limited to read-only access for the server-side role.
GRANT SELECT ON TABLE public.planos TO service_role;
