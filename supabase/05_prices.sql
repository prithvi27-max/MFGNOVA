-- Lower default prices (per month, rupees) and apply them to existing customers.
update modules set default_price = case key
  when 'quotes' then 199 when 'invoices' then 199 when 'po' then 299
  when 'stock' then 299 when 'sales' then 149 when 'accounts' then 399 else default_price end;
update org_modules om set price_month = m.default_price from modules m where m.key = om.module_key;
