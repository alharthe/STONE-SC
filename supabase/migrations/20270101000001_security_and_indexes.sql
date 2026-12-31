alter sequence public.profiles_customer_number_seq restart with 10;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

create index if not exists audit_events_actor_id_idx on public.audit_events(actor_id);
create index if not exists bank_accounts_owner_id_idx on public.bank_accounts(owner_id);
create index if not exists bank_transactions_account_id_idx on public.bank_transactions(account_id);
create index if not exists contacts_contact_user_id_idx on public.contacts(contact_user_id);
create index if not exists contacts_owner_id_idx on public.contacts(owner_id);
create index if not exists government_documents_character_id_idx on public.government_documents(character_id);
create index if not exists government_documents_owner_id_idx on public.government_documents(owner_id);
create index if not exists messages_recipient_id_idx on public.messages(recipient_id);
create index if not exists messages_sender_id_idx on public.messages(sender_id);
create index if not exists sector_memberships_sector_id_idx on public.sector_memberships(sector_id);
create index if not exists sector_records_created_by_idx on public.sector_records(created_by);
create index if not exists sector_records_sector_id_idx on public.sector_records(sector_id);
create index if not exists sector_memberships_user_sector_idx on public.sector_memberships(user_id,sector_id);