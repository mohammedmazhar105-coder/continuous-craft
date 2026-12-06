-- Invitations can now be explicitly declined by the invited contractor. A
-- declined invitation no longer counts against the three active invitations.

ALTER TYPE "InvitationStatus" ADD VALUE 'declined';
