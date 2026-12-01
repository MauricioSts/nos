// Tipos do contrato da API — copiados literalmente. Não mude sem mudar no backend.

export type Side = 'a' | 'b';
export type Category = 'date' | 'viagem' | 'role' | 'casa' | 'comida' | 'especial';

export interface User { id: string; email: string; name: string }

export interface Couple {
  id: string;
  nameA: string;            // nome exibido do lado "a" (quem criou o casal)
  nameB: string;            // nome exibido do lado "b"
  since: string;            // YYYY-MM-DD, "juntos desde"
  inviteCode: string | null; // ex. "K7Q2MX" — só enquanto o casal tem 1 membro; depois null
  members: { userId: string; side: Side; name: string }[];
}

export interface Me { user: User; couple: Couple | null; side: Side | null }

export interface Photo {
  id: string;
  kind: 'photo' | 'video'; // vídeo: url/thumbUrl são o pôster
  url: string;       // URL absoluta da variante "full" (1600px máx., avif nas novas, webp nas antigas)
  thumbUrl: string;  // URL absoluta da variante "thumb" (480px, webp)
  videoUrl: string | null; // MP4 H.264 720p, só quando status = 'ready'
  status: 'processing' | 'ready' | 'failed';
  durationMs: number | null;
  width: number;     // da variante full
  height: number;
  position: number;  // ordem, começando em 0
}

export interface Memory {
  id: string;
  title: string;                  // 1–60 caracteres
  date: string;                   // YYYY-MM-DD
  place: string;                  // 0–50 caracteres ("" = sem lugar)
  category: Category;
  favorite: boolean;              // compartilhado pelo casal
  photos: Photo[];                // 1–10 fotos/vídeos, ordenados por position
  ratings: { a?: number; b?: number };  // inteiros 1–10
  notes: { a?: string; b?: string };    // 0–240 caracteres
  createdBy: Side;
  seenBy: Side[];                 // lados que já abriram/comentaram (quem criou sempre está)
  createdAt: string;
  updatedAt: string;
}

export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string> };
}
