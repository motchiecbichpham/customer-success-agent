import type { Customer, Qualification, Ticket } from "../../types";

export interface CRM {
  name: string;

  fetchNewTickets(): Promise<Ticket[]>;
  getCustomer(customerId: string): Promise<Customer | undefined>;

  updateTicket(ticketId: string, team: string, q: Qualification): Promise<void>;

  postReply(ticketId: string, text: string): Promise<void>;

  postInternalNote(ticketId: string, text: string): Promise<void>;
}
