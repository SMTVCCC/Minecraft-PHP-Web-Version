<?php
namespace VoxelCraft\Api\Model;

class Room {
    /** @var array<string, array{uuid: string, name: string, connected_at: int}> */
    public array $members = [];

    public function __construct(
        public string $room,
        public string $name,
        public int $max,
        public ?int $worldId,
        public array $mods,
        public int $createdAt = 0,
    ) {
        $this->createdAt = $createdAt ?: time();
    }

    public static function fromRow(array $row): self {
        $mods = json_decode($row['mods'] ?? '[]', true) ?? [];
        return new self(
            $row['room'],
            $row['name'],
            (int)$row['max'],
            $row['world_id'] ? (int)$row['world_id'] : null,
            is_array($mods) ? $mods : [],
            (int)($row['created_at'] ?? time()),
        );
    }
}
