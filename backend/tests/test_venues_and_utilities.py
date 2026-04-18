"""Tests for venues, events, games, and utility endpoints"""
import pytest
import requests

class TestVenues:
    """Venue and event endpoint tests"""

    def test_get_nearby_venues(self, base_url, api_client, auth_headers):
        """Test GET /api/venues/nearby with NYC coordinates"""
        response = api_client.get(
            f"{base_url}/api/venues/nearby?latitude=40.7128&longitude=-74.0060&radius=5000",
            headers=auth_headers
        )
        assert response.status_code == 200, f"Get venues failed: {response.text}"
        data = response.json()
        assert "venues" in data
        assert isinstance(data["venues"], list)

    def test_get_nearby_events(self, base_url, api_client, auth_headers):
        """Test GET /api/events/nearby with NYC coordinates"""
        response = api_client.get(
            f"{base_url}/api/events/nearby?latitude=40.7128&longitude=-74.0060&radius=25",
            headers=auth_headers
        )
        assert response.status_code == 200, f"Get events failed: {response.text}"
        data = response.json()
        assert "events" in data
        assert isinstance(data["events"], list)

class TestGames:
    """Game endpoint tests"""

    def test_get_trivia_questions(self, base_url, api_client, auth_headers):
        """Test GET /api/games/trivia"""
        response = api_client.get(
            f"{base_url}/api/games/trivia?count=5",
            headers=auth_headers
        )
        assert response.status_code == 200, f"Get trivia failed: {response.text}"
        data = response.json()
        assert "questions" in data
        assert isinstance(data["questions"], list)

    def test_get_music_trivia(self, base_url, api_client, auth_headers):
        """Test GET /api/games/music-trivia"""
        response = api_client.get(
            f"{base_url}/api/games/music-trivia",
            headers=auth_headers
        )
        assert response.status_code == 200, f"Get music trivia failed: {response.text}"
        data = response.json()
        assert "trivia" in data
        assert isinstance(data["trivia"], list)

class TestGIFs:
    """GIF endpoint tests"""

    def test_search_gifs(self, base_url, api_client, auth_headers):
        """Test GET /api/gifs/search"""
        response = api_client.get(
            f"{base_url}/api/gifs/search?query=love&limit=10",
            headers=auth_headers
        )
        assert response.status_code == 200, f"GIF search failed: {response.text}"
        data = response.json()
        assert "gifs" in data
        assert isinstance(data["gifs"], list)

    def test_get_trending_gifs(self, base_url, api_client, auth_headers):
        """Test GET /api/gifs/trending"""
        response = api_client.get(
            f"{base_url}/api/gifs/trending?limit=10",
            headers=auth_headers
        )
        assert response.status_code == 200, f"Get trending GIFs failed: {response.text}"
        data = response.json()
        assert "gifs" in data

class TestUtilities:
    """Utility endpoint tests"""

    def test_get_conversation_starters(self, base_url, api_client):
        """Test GET /api/conversation-starters (no auth required)"""
        response = api_client.get(f"{base_url}/api/conversation-starters")
        assert response.status_code == 200, f"Get conversation starters failed: {response.text}"
        data = response.json()
        assert "questions" in data
        assert isinstance(data["questions"], list)
        assert len(data["questions"]) > 0

    def test_get_member_types(self, base_url, api_client):
        """Test GET /api/member-types (no auth required)"""
        response = api_client.get(f"{base_url}/api/member-types")
        assert response.status_code == 200, f"Get member types failed: {response.text}"
        data = response.json()
        assert "types" in data
        assert isinstance(data["types"], list)
        expected_types = ["gamer", "workout_junkie", "avid_reader", "world_traveler", "foodie"]
        for expected in expected_types:
            assert expected in data["types"], f"Missing member type: {expected}"

    def test_root_endpoint(self, base_url, api_client):
        """Test GET /api/ root endpoint"""
        response = api_client.get(f"{base_url}/api/")
        assert response.status_code == 200
        data = response.json()
        assert "message" in data
        assert "version" in data
