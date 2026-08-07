-- Unprotected table has no alter table statement
CREATE TABLE unprotected_table (id int);

-- Table with RLS enabled but no policy (Message B)
CREATE TABLE rls_only_table (id int);
ALTER TABLE rls_only_table ENABLE ROW LEVEL SECURITY;

-- Protected table has both RLS and policy
CREATE TABLE protected_table (id int);
ALTER TABLE protected_table ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Select policy" ON protected_table FOR SELECT USING (true);

-- 'orders' is referenced by the R02 and R03 fixtures. Protected so those
-- fixtures exercise their own rule without tripping R05.
CREATE TABLE orders (id int);
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Orders select" ON orders FOR SELECT USING (true);
