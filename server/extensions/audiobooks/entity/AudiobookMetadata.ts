import Media from '@server/entity/Media';
import { resolveDbType } from '@server/utils/DbColumnHelper';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Local snapshot of an audiobook's display data, one row per audiobook
 * `media` row. Request lists, cards and notifications read this instead of
 * calling Hardcover. Filled on request and by the Chaptarr scan.
 */
@Entity()
export class AudiobookMetadata {
  @PrimaryGeneratedColumn()
  public id: number;

  @OneToOne(() => Media, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn()
  public media: Media;

  @Column()
  @Index({ unique: true })
  public hardcoverId: number;

  @Column({ type: 'varchar' })
  public title: string;

  @Column({ type: 'varchar', nullable: true })
  public subtitle?: string | null;

  @Column({ type: 'simple-json' })
  public authors: string[];

  @Column({ type: 'simple-json' })
  public narrators: string[];

  @Column({ type: 'varchar', nullable: true })
  public coverUrl?: string | null;

  @Column({ type: 'varchar', nullable: true })
  public asin?: string | null;

  @Column({ type: 'integer', nullable: true })
  public durationSeconds?: number | null;

  @Column({ type: 'varchar', nullable: true })
  public seriesName?: string | null;

  @Column({ type: 'float', nullable: true })
  public seriesPosition?: number | null;

  @Column({ type: 'integer', nullable: true })
  public releaseYear?: number | null;

  @Column({ type: 'integer', nullable: true })
  public chaptarrBookId?: number | null;

  @Column({ type: 'integer', nullable: true })
  public chaptarrAuthorId?: number | null;

  @UpdateDateColumn({
    type: resolveDbType('datetime'),
    default: () => 'CURRENT_TIMESTAMP',
  })
  public updatedAt: Date;

  constructor(init?: Partial<AudiobookMetadata>) {
    Object.assign(this, init);
  }
}

export default AudiobookMetadata;
