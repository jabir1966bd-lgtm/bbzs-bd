-- ============================================================================
-- Migration 002: Row Level Security, Anti-Tamper Triggers & Financial Guards
-- ============================================================================

-- Helper: Resolve current member_id from authenticated Supabase JWT
CREATE OR REPLACE FUNCTION public.current_member_id()
RETURNS UUID
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.members WHERE profile_id = auth.uid() LIMIT 1;
$$;

-- Helper: Check if authenticated user is an active member with a specific permission
CREATE OR REPLACE FUNCTION public.auth_has_permission(perm_code TEXT)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.members m
    JOIN public.member_positions mp ON mp.member_id = m.id AND mp.ended_at IS NULL
    JOIN public.roles r ON r.id = mp.role_id
    LEFT JOIN public.role_permissions rp ON rp.role_id = r.id
    LEFT JOIN public.permissions p ON p.id = rp.permission_id
    WHERE m.profile_id = auth.uid()
      AND m.status = 'active'
      AND (r.is_admin = TRUE OR p.code = perm_code)
  );
$$;

-- Trigger: Enforce Audit Log Immutability (Nobody can UPDATE or DELETE audit logs)
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs are strictly immutable and cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- Trigger: Prevent silent editing or deletion of Approved transactions, and prevent self-approval
CREATE OR REPLACE FUNCTION public.guard_transaction_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_allow_self BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'approved' THEN
      RAISE EXCEPTION 'Approved transactions cannot be deleted. Use a reversal entry instead.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'approved' THEN
      RAISE EXCEPTION 'Approved transactions are immutable. Create a reversal transaction instead.';
    END IF;
    IF NEW.status = 'approved' AND OLD.status = 'pending' THEN
      SELECT allow_self_approval INTO v_allow_self FROM public.organization_settings WHERE id = 1;
      IF COALESCE(v_allow_self, FALSE) = FALSE AND NEW.approved_by = OLD.submitted_by THEN
        RAISE EXCEPTION 'Approvers cannot approve their own submitted transactions.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_transaction_integrity ON public.transactions;
CREATE TRIGGER trg_guard_transaction_integrity
  BEFORE UPDATE OR DELETE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_transaction_integrity();

-- Enable RLS across all sensitive tables
ALTER TABLE public.organization_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Policies (Idempotent Drop & Recreate)
DROP POLICY IF EXISTS "Authenticated users read org settings" ON public.organization_settings;
CREATE POLICY "Authenticated users read org settings"
  ON public.organization_settings FOR SELECT
  TO authenticated USING (TRUE);

DROP POLICY IF EXISTS "Admins manage org settings" ON public.organization_settings;
CREATE POLICY "Admins manage org settings"
  ON public.organization_settings FOR ALL
  TO authenticated USING (public.auth_has_permission('manage_settings'))
  WITH CHECK (public.auth_has_permission('manage_settings'));

DROP POLICY IF EXISTS "View members by permission or self" ON public.members;
CREATE POLICY "View members by permission or self"
  ON public.members FOR SELECT
  TO authenticated USING (
    profile_id = auth.uid() OR public.auth_has_permission('view_members')
  );

DROP POLICY IF EXISTS "Add members by permission" ON public.members;
CREATE POLICY "Add members by permission"
  ON public.members FOR INSERT
  TO authenticated WITH CHECK (public.auth_has_permission('add_members'));

DROP POLICY IF EXISTS "Edit members by permission" ON public.members;
CREATE POLICY "Edit members by permission"
  ON public.members FOR UPDATE
  TO authenticated USING (public.auth_has_permission('edit_members') OR public.auth_has_permission('approve_members'))
  WITH CHECK (public.auth_has_permission('edit_members') OR public.auth_has_permission('approve_members'));

DROP POLICY IF EXISTS "View transactions by permission or own" ON public.transactions;
CREATE POLICY "View transactions by permission or own"
  ON public.transactions FOR SELECT
  TO authenticated USING (
    public.auth_has_permission('view_financials')
    OR member_id = public.current_member_id()
    OR submitted_by = public.current_member_id()
  );

DROP POLICY IF EXISTS "Submit pending transactions only" ON public.transactions;
CREATE POLICY "Submit pending transactions only"
  ON public.transactions FOR INSERT
  TO authenticated WITH CHECK (
    status = 'pending'
    AND submitted_by = public.current_member_id()
    AND (
      (entry_kind = 'income' AND public.auth_has_permission('record_deposits'))
      OR (entry_kind = 'expense' AND public.auth_has_permission('record_expenses'))
      OR (entry_kind = 'transfer' AND public.auth_has_permission('manage_banks'))
      OR (entry_kind = 'reversal' AND public.auth_has_permission('reverse_transactions'))
    )
  );

DROP POLICY IF EXISTS "Approve or reject pending transactions" ON public.transactions;
CREATE POLICY "Approve or reject pending transactions"
  ON public.transactions FOR UPDATE
  TO authenticated USING (
    status = 'pending' AND public.auth_has_permission('approve_transactions')
  )
  WITH CHECK (public.auth_has_permission('approve_transactions'));

DROP POLICY IF EXISTS "View audit logs with permission" ON public.audit_logs;
CREATE POLICY "View audit logs with permission"
  ON public.audit_logs FOR SELECT
  TO authenticated USING (public.auth_has_permission('view_audit_logs'));

DROP POLICY IF EXISTS "Insert audit logs authenticated" ON public.audit_logs;
CREATE POLICY "Insert audit logs authenticated"
  ON public.audit_logs FOR INSERT
  TO authenticated WITH CHECK (actor_user_id = auth.uid());

DROP POLICY IF EXISTS "View own notifications" ON public.notifications;
CREATE POLICY "View own notifications"
  ON public.notifications FOR SELECT
  TO authenticated USING (
    recipient_member_id = public.current_member_id()
    OR (required_permission IS NOT NULL AND public.auth_has_permission(required_permission))
  );
